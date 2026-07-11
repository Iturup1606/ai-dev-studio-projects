import React from 'react';

export function StarRow({ stars, maxStars }) {
  const progress = Math.max(0, (stars || 1) - 1);
  const goldFilled = Math.min(progress, 5);
  const blueFilled = Math.min(Math.max(0, progress - 5), 5);
  const hasBlueTier = (maxStars || 5) > 5;
  return (
    <div className="star-row-wrap">
      <div className="star-row">
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={`star ${i <= goldFilled ? 'star-filled' : 'star-empty'}`}>★</span>
        ))}
      </div>
      {hasBlueTier && (
        <div className="star-row star-row-blue">
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={`star star-blue ${i <= blueFilled ? 'star-filled' : 'star-empty'}`}>★</span>
          ))}
        </div>
      )}
    </div>
  );
}

export default StarRow;
