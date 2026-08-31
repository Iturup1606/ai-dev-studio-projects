import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// Приём заявок в «Участниках»: до рестайла блок жил только в немонтируемой
// AllianceMembersPanel, и альянс «по заявке» не мог набрать никого.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import { InfoProvider } from './InfoTooltip';
import AllianceMembersStage from './AllianceMembersStage';

const GUILD = {
  id: 'g1',
  name: 'Blood Wolves',
  tag: 'BW',
  ownerId: 'u1',
  members: [
    { id: 'u1', firstName: 'Магистр', role: 'magister', power: 1000, glory: 50 },
    { id: 'u3', firstName: 'Рядовой', role: 'recruit', power: 500, glory: 10 },
  ],
  activity: { members: [] },
  applications: [{ userId: 'u2', userName: 'Новичок', lordLevel: 7, at: Date.now() }],
};

const wrap = (node) => render(
  <I18nProvider initialLocale="ru">
    <InfoProvider>{node}</InfoProvider>
  </I18nProvider>,
);

beforeEach(() => { api.mockReset(); api.mockResolvedValue({ alliance: { ...GUILD, applications: [] } }); });

describe('Участники — приём заявок', () => {
  it('управляющий видит заявку с именем и уровнем, ✓ зовёт resolve с accept=true', async () => {
    const onUpdate = vi.fn();
    wrap(<AllianceMembersStage userId="u1" guild={GUILD} isMagister canManage onUpdate={onUpdate} onLeave={() => {}} />);

    expect(screen.getByText('Новичок')).toBeTruthy();
    expect(screen.getByText(/ур\.?\s*7/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Принять заявку' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/alliance/application/resolve', { userId: 'u1', applicantId: 'u2', accept: true }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
  });

  it('✗ зовёт resolve с accept=false', async () => {
    wrap(<AllianceMembersStage userId="u1" guild={GUILD} isMagister canManage onUpdate={() => {}} onLeave={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить заявку' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/alliance/application/resolve', { userId: 'u1', applicantId: 'u2', accept: false }));
  });

  it('рядовой участник блок заявок не видит', () => {
    wrap(<AllianceMembersStage userId="u3" guild={GUILD} isMagister={false} canManage={false} onUpdate={() => {}} onLeave={() => {}} />);
    expect(screen.queryByText('Новичок')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Принять заявку' })).toBeNull();
  });

  it('ошибка приёма показывается, а не глотается', async () => {
    api.mockRejectedValue(new Error('Альянс заполнен'));
    const { container } = wrap(<AllianceMembersStage userId="u1" guild={GUILD} isMagister canManage onUpdate={() => {}} onLeave={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Принять заявку' }));
    await waitFor(() => expect(container.querySelector('.al-mems__error')).toBeTruthy());
    expect(container.querySelector('.al-mems__error').textContent).toContain('Альянс заполнен');
  });
});
