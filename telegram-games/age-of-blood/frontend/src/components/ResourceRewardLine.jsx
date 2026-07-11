import React from 'react';
import ResourceIcon from './ResourceIcon';
import { sortedResourceEntries } from '../app/gameUiShared';

/** Строка награды: «150 [icon] · 100 [icon]» — единый стиль с главным экраном. */
export default function ResourceRewardLine({
  reward,
  fmt,
  separator = ' · ',
  className = '',
  iconSize = 'xs',
  showPlus = false,
}) {
  const entries = sortedResourceEntries(reward);
  if (!entries.length) return null;

  return (
    <span className={`resource-reward-line ${className}`.trim()}>
      {entries.map(([type, amount], index) => (
        <React.Fragment key={type}>
          {index > 0 && <span className="resource-reward-line__sep">{separator.trim()}</span>}
          <span className="resource-reward-line__part">
            {showPlus && amount > 0 ? '+' : ''}
            {fmt(amount)}
            <ResourceIcon type={type} size={iconSize} />
          </span>
        </React.Fragment>
      ))}
    </span>
  );
}
