import { describe, expect, it } from 'vitest';

import { FX_VER, STATUS_META, statusIconSrc } from './battleEffects';

// SW кэширует /images/* CacheFirst на 30 дней: все иконки статусов обязаны
// нести ?v=, иначе замена иконки на проде до игрока не доезжает.
describe('statusIconSrc · cache-bust', () => {
  it('иконки v3-пака (/images/vfx/effects) версионируются', () => {
    expect(statusIconSrc('burn')).toBe(`/images/vfx/effects/ic_burn.webp?v=${FX_VER}`);
    expect(statusIconSrc('shield')).toBe(`/images/vfx/effects/ic_shield.webp?v=${FX_VER}`);
    expect(statusIconSrc('taunt')).toBe(`/images/vfx/effects/fx_taunt.webp?v=${FX_VER}`);
  });

  it('fallback-иконки battle-fx тоже версионируются', () => {
    // haste раньше уходил в этот фолбэк — но файла status-haste.webp не было
    // никогда, и бейдж «Ускорение» рисовался битым. Теперь у него настоящая
    // иконка v3-пака; фолбэк проверяем на статусе, которого нет в карте.
    expect(statusIconSrc('haste')).toBe(`/images/vfx/effects/ic_spd_up.webp?v=${FX_VER}`);
    expect(statusIconSrc('unknown_status')).toBe(`/images/battle-fx/status-unknown_status.webp?v=${FX_VER}`);
  });

  it('у каждого статуса из STATUS_META иконка с cache-bust', () => {
    Object.keys(STATUS_META).forEach((type) => {
      if (type === 'dispel') return; // событие, а не статус — иконки-файла нет
      expect(statusIconSrc(type)).toContain(`?v=${FX_VER}`);
    });
  });
});

describe('STATUS_META.dispel', () => {
  it('мета для флоатера dispel: иконка, labelKey, цвет', () => {
    expect(STATUS_META.dispel).toBeTruthy();
    expect(STATUS_META.dispel.labelKey).toBe('statusFx.dispel');
    expect(STATUS_META.dispel.icon).toBeTruthy();
    expect(STATUS_META.dispel.color).toBeTruthy();
  });
});
