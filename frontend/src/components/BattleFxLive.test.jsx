import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { ImpactBurst2DLive, SheetFxLive } from './BattleFxLive';
import { BATTLE_ARENA_VFX, BATTLE_ARENA_VFX_VER, elementBurstVfx, statusVfxSheet } from '../data/battleArenaVfx';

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

// VFX-листы battle-arena (донор): one-shot спрайт поверх юнита.
describe('SheetFxLive · листы battle-arena', () => {
  it('рендерит canvas-лист из реестра (src совпадает с файлом донора)', () => {
    const { container } = render(<SheetFxLive name="fx_heal" />);
    const wrap = container.querySelector('.battle-sheet-fx');
    expect(wrap).toBeTruthy();
    // ауры крепятся ниже (к ступням) — модификатор --aura
    expect(wrap.className).toContain('battle-sheet-fx--aura');
    const canvas = wrap.querySelector('canvas');
    expect(canvas).toBeTruthy();
    // src версионируется (?v=): SW кэширует /images/* CacheFirst на 30 дней,
    // без cache-bust замена листа на проде до игроков не доезжает.
    expect(BATTLE_ARENA_VFX.fx_heal.src).toBe(`/images/battle-arena/vfx/fx_heal.webp?v=${BATTLE_ARENA_VFX_VER}`);
  });

  it('вспышка попадания — без модификатора --aura, масштаб уходит в CSS-переменную', () => {
    const { container } = render(<SheetFxLive name="fx_nuke" scale={1.4} />);
    const wrap = container.querySelector('.battle-sheet-fx');
    expect(wrap).toBeTruthy();
    expect(wrap.className).not.toContain('battle-sheet-fx--aura');
    expect(wrap.style.getPropertyValue('--sheet-fx-scale')).toBe('1.4');
  });

  it('неизвестный лист не рендерится вовсе', () => {
    const { container } = render(<SheetFxLive name="fx_no_such_sheet" />);
    expect(container.querySelector('.battle-sheet-fx')).toBeNull();
  });

  it('реестр покрывает все 25 листов донора с сеткой кадров', () => {
    const names = Object.keys(BATTLE_ARENA_VFX);
    expect(names.length).toBe(23); // 25 файлов: heal.webp/shield.webp — неиспользуемые дубли heal_tree/shield_bubble
    for (const sheet of Object.values(BATTLE_ARENA_VFX)) {
      expect(sheet.src).toMatch(new RegExp(`^/images/battle-arena/vfx/[\\w.-]+\\.webp\\?v=${BATTLE_ARENA_VFX_VER}$`));
      expect(sheet.cols).toBeGreaterThan(0);
      expect(sheet.rows).toBeGreaterThan(0);
      expect(sheet.frames).toBeGreaterThan(0);
      expect(sheet.frames).toBeLessThanOrEqual(sheet.cols * sheet.rows);
    }
  });

  it('стихия атакующего → лист попадания (fire/ice/lightning/прочее)', () => {
    expect(elementBurstVfx('fire')).toBe('fx_fire');
    expect(elementBurstVfx('❄️ frost')).toBe('ice');
    expect(elementBurstVfx('lightning')).toBe('fx_spark');
    expect(elementBurstVfx('dark')).toBe('fx_burst');
    expect(elementBurstVfx('')).toBe('fx_burst');
  });

  it('статус → аура наложения (щит/усиление/дебафф/реген)', () => {
    expect(statusVfxSheet('shield')).toBe('fx_buffaura');
    expect(statusVfxSheet('buff')).toBe('fx_strength');
    expect(statusVfxSheet('buff_crit')).toBe('fx_strength');
    expect(statusVfxSheet('curse')).toBe('fx_debuffaura');
    expect(statusVfxSheet('burn')).toBe('fx_debuffaura');
    expect(statusVfxSheet('regen')).toBe('fx_heal');
    expect(statusVfxSheet('unknown_status')).toBeNull();
  });
});
