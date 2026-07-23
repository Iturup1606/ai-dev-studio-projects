import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { ImpactBurst2DLive } from './BattleFxLive';

// Релиз 1.4.9: вспышка удара позиционируется по бойцу-цели (координаты в %
// от .battle-field), а не жёстко у края арены (CSS top:35%; left/right:10%).
describe('ImpactBurst2DLive · позиционирование по цели', () => {
  it('с point вспышка ставится в координаты цели и центрируется', () => {
    const { container } = render(<ImpactBurst2DLive side="right" tone="physical" point={{ x: 62.5, y: 40 }} />);
    const el = container.querySelector('.battle-burst2d');
    expect(el).toBeTruthy();
    expect(el.style.left).toBe('62.5%');
    expect(el.style.top).toBe('40%');
    expect(el.style.transform).toBe('translate(-50%, -50%)');
  });

  it('без point — старое поведение (позиция из CSS по стороне)', () => {
    const { container } = render(<ImpactBurst2DLive side="left" tone="fire" />);
    const el = container.querySelector('.battle-burst2d');
    expect(el).toBeTruthy();
    expect(el.style.left).toBe('');
    expect(el.className).toContain('battle-burst2d--left');
    expect(el.className).toContain('battle-burst2d--fire');
  });
});
