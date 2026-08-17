/**
 * Отчёт боя: стороны (2.0.20).
 *
 * Заказ владельца: «вкладка урона вражеского отряда и индикатор стороны, чтобы
 * отчёт читался легко». Раньше по врагу было две строки в самом низу — урон и
 * криты: свой разбор подробный, чужой почти никакой, и понять, почему бой
 * сложился именно так, было нельзя.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const src = fs.readFileSync(path.join(__dirname, 'BattleOutcomePanel.jsx'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, 'BattleOutcomePanel.css'), 'utf8');

describe('переключатель сторон', () => {
  it('обе стороны читаются одним набором метрик', () => {
    // Ключевое: metrics считаются от ВЫБРАННОЙ стороны, а не всегда от своей.
    expect(src).toMatch(/const current = isEnemy \? enemy : ally/);
    expect(src).toMatch(/combatSideMetricRows\(current, fmt\)/);
    expect(src).toMatch(/current\?\.skillUses/);
  });

  it('старый куцый блок врага убран — он стал полноценной вкладкой', () => {
    expect(src).not.toMatch(/battleReport\.enemyDamage/);
  });

  it('вкладки доступны с клавиатуры и озвучиваются', () => {
    expect(src).toMatch(/role="tablist"/);
    expect(src).toMatch(/aria-selected=\{isEnemy\}/);
  });
});

describe('индикатор стороны', () => {
  it('цвет говорит о стороне трижды: точка, вкладка, кромка блока', () => {
    expect(css).toMatch(/\.report-sides__tab--ally \.report-sides__dot \{ background: #6aa8e0/);
    expect(css).toMatch(/\.report-sides__tab--enemy \.report-sides__dot \{ background: #e0574f/);
    expect(css).toMatch(/\.report-side-block--enemy::before \{ background: #e0574f/);
  });

  it('фокус виден, анимация уважает системную настройку', () => {
    expect(css).toMatch(/\.report-sides__tab:focus-visible/);
    expect(css).toMatch(/prefers-reduced-motion/);
  });
});
