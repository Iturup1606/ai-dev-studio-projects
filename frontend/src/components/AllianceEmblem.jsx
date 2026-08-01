import React from 'react';
import { useI18n } from '../i18n';
import { allianceEmblemArt, ALLIANCE_EMBLEMS, EMBLEM_TINTS } from '../utils/allianceAssetsV3';

// Общие строительные блоки эмблемы альянса: щит + символ + цвет.
// Вынесено из AllianceTab.jsx, чтобы переиспользовать в панелях
// (браузер альянсов, инфо-вид, участники, война) без циклических импортов.

export const SHIELD_SHAPES = ['kite', 'heater', 'round', 'wing'];
export const EMBLEM_SYMBOLS = ['🐉', '⚔️', '🛡️', '👑', '🔥', '⚡', '💀', '🦅', '🌙', '🗡️', '🐺', '☠️'];
export const EMBLEM_COLORS = ['#8b1a1a', '#1a3a6b', '#1a5c3a', '#5c3a1a', '#3a1a5c', '#8b6914', '#2a2a2a', '#6b1a4a'];

export function AllianceIcon({ src, alt = '', className = '' }) {
  return <img src={src} alt={alt} className={`alliance-ui-icon ${className}`.trim()} draggable={false} />;
}

/** Устойчивый выбор герба для альянсов, созданных до пакета. */
function fallbackArt(e) {
  const seed = `${e.symbol || ''}${e.color || ''}${e.shield || ''}`;
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return ALLIANCE_EMBLEMS[h % ALLIANCE_EMBLEMS.length];
}

export function AllianceEmblem({ emblem, size = 48, legacy = false }) {
  const e = emblem || { shield: 'kite', symbol: '🛡️', color: '#8b1a1a' };
  // Новый герб (пакет alliance-complete-pack) — готовый рисунок с цветовым
  // акцентом. У альянсов, созданных раньше, поля art нет: вместо старого
  // «щит + символ + цвет» подставляем один из пяти пакетных, иначе рядом с
  // новым интерфейсом висит эмодзи из прошлой версии (замечание владельца).
  // legacy оставлен для конструктора герба, где нужен именно старый вид.
  const art = e.art || (legacy ? null : fallbackArt(e));
  if (art) {
    return (
      <img
        className="alliance-emblem alliance-emblem--art"
        src={allianceEmblemArt(art)}
        alt=""
        aria-hidden
        draggable={false}
        style={{ width: size, height: size, filter: EMBLEM_TINTS[e.tint] || EMBLEM_TINTS.crimson }}
      />
    );
  }
  return (
    <span
      className={`alliance-emblem alliance-emblem--${e.shield || 'kite'}`}
      style={{ width: size, height: size, background: e.color }}
      title={e.symbol}
    >
      <span className="alliance-emblem__symbol">{e.symbol || '🛡️'}</span>
    </span>
  );
}

export function EmblemBuilder({ emblem, onChange }) {
  const { t } = useI18n();
  const e = emblem || { shield: 'kite', symbol: '🛡️', color: EMBLEM_COLORS[0] };
  return (
    <div className="alliance-emblem-builder">
      <div className="alliance-emblem-preview">
        <AllianceEmblem emblem={e} size={64} legacy />
      </div>
      <p className="cds-hint">{t('alliance.emblem.shape')}</p>
      <div className="alliance-picker-row">
        {SHIELD_SHAPES.map((s) => (
          <button
            key={s}
            type="button"
            className={`alliance-picker-btn ${e.shield === s ? 'alliance-picker-active' : ''}`}
            onClick={() => onChange({ ...e, shield: s })}
          >
            <span className={`alliance-emblem alliance-emblem--${s}`} style={{ width: 28, height: 28, background: e.color }} />
          </button>
        ))}
      </div>
      <p className="cds-hint">{t('alliance.emblem.symbol')}</p>
      <div className="alliance-picker-row">
        {EMBLEM_SYMBOLS.map((sym) => (
          <button
            key={sym}
            type="button"
            className={`guild-emblem-btn ${e.symbol === sym ? 'guild-emblem-active' : ''}`}
            onClick={() => onChange({ ...e, symbol: sym })}
          >
            {sym}
          </button>
        ))}
      </div>
      <p className="cds-hint">{t('alliance.emblem.color')}</p>
      <div className="alliance-picker-row">
        {EMBLEM_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={`alliance-color-btn ${e.color === c ? 'alliance-picker-active' : ''}`}
            style={{ background: c }}
            onClick={() => onChange({ ...e, color: c })}
          />
        ))}
      </div>
    </div>
  );
}
