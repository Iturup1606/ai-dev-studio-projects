import React from 'react';
import { RES_META, fmt } from '../app/gameUiShared';

export default function ResourceFloatLayer({ floats }) {
  if (!floats.length) return null;
  return (
    <div className="resource-float-layer" aria-hidden>
      {floats.map((f) => (
        <span
          key={f.id}
          className="resource-float"
          style={{ left: `${f.x}%`, top: `${f.y}%`, '--float-color': RES_META[f.key]?.color || '#6fcf97' }}
        >
          +{fmt(Math.floor(f.amount))}
        </span>
      ))}
    </div>
  );
}
