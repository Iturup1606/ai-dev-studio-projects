import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// Внутренние экраны альянса V3: настройки и дерево технологий (1.9.31).
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import { InfoProvider } from './InfoTooltip';
import { StageEditContext } from './useStageEditor';
import AllianceSettingsStage from './AllianceSettingsStage';
import AllianceTechTree from './AllianceTechTree';

const GUILD = {
  id: 'g1',
  name: 'Blood Wolves',
  tag: 'BW',
  level: 5,
  language: 'en',
  joinMode: 'open',
  minLordLevel: 3,
  memberCount: 12,
  maxMembers: 30,
  emblem: { art: 'iron-crown', tint: 'gold' },
  applications: [{ userId: 'u2', at: Date.now() }],
  buildings: { academy: 2 },
  tech: { war_drill: 1 },
};

const CONFIG = {
  techTree: [
    { id: 'war_drill', category: 'combat', name: 'War Drill', maxLevel: 5, baseCost: 400, costScale: 1.5, requiresAcademy: 1, resCost: { wood: 300 } },
    { id: 'harvest_rite', category: 'economy', name: 'Harvest Rite', maxLevel: 5, baseCost: 350, costScale: 1.45, requiresAcademy: 2, resCost: { wood: 250 } },
    { id: 'forge_pact', category: 'economy', name: 'Forge Pact', maxLevel: 5, baseCost: 380, costScale: 1.48, requiresAcademy: 3, resCost: { stone: 200 } },
    { id: 'glory_banner', category: 'support', name: 'Glory Banner', maxLevel: 5, baseCost: 420, costScale: 1.5, requiresAcademy: 4, resCost: {} },
    { id: 'war_horn', category: 'boss', name: 'War Horn', maxLevel: 3, baseCost: 600, costScale: 1.6, requiresAcademy: 5, resCost: {} },
  ],
};

// Панели живут внутри сцены и берут координаты из контекста правки.
const wrap = (node) => render(
  <I18nProvider initialLocale="en">
    <InfoProvider>
      <StageEditContext.Provider value={{ at: (_k, rect) => rect, tab: 'settings' }}>
        {node}
      </StageEditContext.Provider>
    </InfoProvider>
  </I18nProvider>,
);

beforeEach(() => { api.mockReset(); api.mockResolvedValue({}); });

describe('Настройки альянса (V3)', () => {
  it('участник не может править и не видит роспуск', () => {
    const { container } = wrap(<AllianceSettingsStage userId="u1" guild={GUILD} myRole="recruit" onUpdate={() => {}} onLeave={() => {}} />);
    const disband = container.querySelector('.al-set__action--danger');
    expect(disband.disabled).toBe(true);
    // Поля закрыты: настройки меняет только Магистр, и это проверяет сервер.
    for (const input of container.querySelectorAll('.al-set__panel input')) {
      expect(input.disabled).toBe(true);
    }
  });

  it('выход спрашивает подтверждение, а не уходит по первому нажатию', async () => {
    // Раньше кнопка выходила сразу — терялись роль и вклад в альянсе.
    const onLeave = vi.fn();
    const { container } = wrap(<AllianceSettingsStage userId="u1" guild={GUILD} myRole="recruit" onUpdate={() => {}} onLeave={onLeave} />);
    fireEvent.click(container.querySelectorAll('.al-set__action')[0]);
    expect(api).not.toHaveBeenCalled();
    // Кнопка сцены и кнопка подтверждения называются одинаково — берём ту,
    // что в открывшемся листе.
    fireEvent.click([...document.querySelectorAll('.confirm-sheet__actions button')].pop());
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/guild/leave', { userId: 'u1' }));
    await waitFor(() => expect(onLeave).toHaveBeenCalled());
  });

  it('роспуск требует точного названия альянса', async () => {
    const { container } = wrap(<AllianceSettingsStage userId="u1" guild={GUILD} myRole="magister" onUpdate={() => {}} onLeave={() => {}} />);
    fireEvent.click(container.querySelector('.al-set__action--danger'));
    const confirm = [...document.querySelectorAll('.al-set__disband button')].pop();
    expect(confirm.disabled).toBe(true);

    fireEvent.change(document.querySelector('.al-set__disband input'), { target: { value: 'Blood Wolve' } });
    expect([...document.querySelectorAll('.al-set__disband button')].pop().disabled).toBe(true);

    fireEvent.change(document.querySelector('.al-set__disband input'), { target: { value: 'Blood Wolves' } });
    fireEvent.click([...document.querySelectorAll('.al-set__disband button')].pop());
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/guild/disband', { userId: 'u1', confirmName: 'Blood Wolves' }));
  });

  it('Магистр меняет тип входа — уходит один запрос настроек', async () => {
    const { container } = wrap(<AllianceSettingsStage userId="u1" guild={GUILD} myRole="magister" onUpdate={() => {}} onLeave={() => {}} />);
    const pills = container.querySelectorAll('.al-set__pill');
    fireEvent.click(pills[1]);
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/alliance/settings', expect.objectContaining({ joinMode: 'application' })));
  });
});

describe('Дерево технологий (V3)', () => {
  const tree = (props = {}) => wrap(
    <AllianceTechTree guild={GUILD} config={CONFIG} canManage busy={false} onUpgradeTech={props.onUpgradeTech || (() => {})} />,
  );

  it('раскрыта одна категория, остальные — свёрнутые строки, и каждая закрывается', () => {
    const { container } = tree();
    expect(container.querySelectorAll('.al-tech__node').length).toBe(1); // в «Бою» один узел
    expect(container.querySelectorAll('.al-tech__cat').length).toBe(4);
    expect(screen.getByText('Combat')).toBeTruthy();
    // Повторное нажатие по заголовку сворачивает категорию (просьба владельца).
    fireEvent.click(container.querySelectorAll('.al-tech__cat-head')[0]);
    expect(container.querySelectorAll('.al-tech__node').length).toBe(0);
  });

  it('клик по свёрнутой категории раскрывает её', () => {
    const { container } = tree();
    fireEvent.click(container.querySelectorAll('.al-tech__cat-head')[1]);
    // В «Экономике» два узла — оба видны в раскрытом блоке.
    expect(container.querySelectorAll('.al-tech__node').length).toBe(2);
    expect(screen.getByText('Harvest Rite')).toBeTruthy();
  });

  it('узел выше уровня Академии заблокирован и не исследуется', () => {
    const onUpgradeTech = vi.fn();
    const { container } = tree({ onUpgradeTech });
    // «Поддержка» требует Академию 4, у альянса 2.
    fireEvent.click(container.querySelectorAll('.al-tech__cat-head')[2]);
    expect(container.querySelector('.al-tech__node.is-locked')).toBeTruthy();
    const cta = container.querySelector('.al-tech__cta');
    expect(cta.disabled).toBe(true);
    fireEvent.click(cta);
    expect(onUpgradeTech).not.toHaveBeenCalled();
  });

  it('доступный узел отправляет исследование', () => {
    const onUpgradeTech = vi.fn();
    const { container } = tree({ onUpgradeTech });
    fireEvent.click(container.querySelector('.al-tech__cta'));
    expect(onUpgradeTech).toHaveBeenCalledWith('war_drill');
  });
});
