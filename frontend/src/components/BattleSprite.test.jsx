import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import BattleSprite from './BattleSprite';

describe('BattleSprite · Velvet Hellblade skeletal rig', () => {
  it('собирает две независимые цепочки плечо → предплечье → меч', () => {
    const { container } = render(
      <BattleSprite
        src="/images/heroes/battle-stance/velvet_hellblade_rig_v4/body.webp"
        alt="Velvet Hellblade"
        isStance
      />,
    );

    expect(screen.getByRole('img', { name: 'Velvet Hellblade' })).toHaveClass('velvet-skeleton');
    expect(container.querySelector('[data-bone="body"]')).toBeInTheDocument();
    expect(container.querySelector('[data-bone="rear-upper-arm"] > [data-bone="rear-forearm"]')).toBeInTheDocument();
    expect(container.querySelector('[data-bone="front-upper-arm"] > [data-bone="front-forearm"]')).toBeInTheDocument();
    expect(container.querySelectorAll('.velvet-skeleton__part--sword')).toHaveLength(2);
  });

  it('зеркалирует собранный риг для противоположной команды', () => {
    render(
      <BattleSprite
        src="/images/heroes/battle-stance/velvet_hellblade_rig_v4/body.webp?v=4"
        alt="Velvet Hellblade enemy"
        isStance
        flip
      />,
    );

    expect(screen.getByRole('img', { name: 'Velvet Hellblade enemy' })).toHaveClass('velvet-skeleton--flip');
  });
});
