import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// api is imported at module load; stub it so nothing hits the network on mount.
vi.mock('../utils/api.js', () => ({ api: vi.fn() }));

import { api } from '../utils/api.js';
import BattleTeamPowerPanel from './BattleTeamPowerPanel';
import { I18nProvider } from '../i18n';

const SNAPSHOT = {
  accountPower: 500,
  power: { base: 400, afterBuildings: 420, afterEquipment: 460, final: 500 },
  heroes: [
    {
      name: 'Aidan', templateId: 'aidan', power: 200,
      powerParts: {
        base: 90, level: 100, stars: 0, rarity: 5, expertise: 0, accountTalents: 0, statLevels: 5, total: 200,
      },
    },
    {
      name: 'Mira', templateId: 'mira', power: 300,
      powerParts: {
        base: 120, level: 0, stars: 60, rarity: 30, expertise: 90, accountTalents: 0, statLevels: 0, total: 300,
      },
    },
  ],
};

function renderPanel(snapshot = SNAPSHOT) {
  api.mockResolvedValue(snapshot);
  return render(
    <I18nProvider initialLocale="ru">
      <BattleTeamPowerPanel userId="u1" battleMode="monsters" battleTeam={['h1', 'h2']} fmt={(n) => String(n)} />
    </I18nProvider>,
  );
}

describe('BattleTeamPowerPanel · разбор мощи героя (powerParts)', () => {
  it('показывает вклад уровня/звёзд/редкости по каждому герою', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => screen.getByText('Aidan'));

    // Aidan: вклад уровня и редкости; звёзды/экспертиза = 0 — не показываем.
    const aidanBlock = screen.getByText('Aidan').closest('.battle-team-power__hero-block');
    expect(aidanBlock.textContent).toContain('база 90');
    expect(aidanBlock.textContent).toContain('+100 за уровень');
    expect(aidanBlock.textContent).toContain('+5 за редкость');
    expect(aidanBlock.textContent).toContain('+5 прокачка');
    expect(aidanBlock.textContent).not.toContain('за звёзды');
    expect(aidanBlock.textContent).not.toContain('экспертиза');

    // Mira: звёзды + экспертиза, без уровня.
    const miraBlock = screen.getByText('Mira').closest('.battle-team-power__hero-block');
    expect(miraBlock.textContent).toContain('+60 за звёзды');
    expect(miraBlock.textContent).toContain('+30 за редкость');
    expect(miraBlock.textContent).toContain('+90 экспертиза');
    expect(miraBlock.textContent).not.toContain('за уровень');
  });

  it('без powerParts (старый сервер) панель рендерится как раньше', async () => {
    renderPanel({
      ...SNAPSHOT,
      heroes: [{ name: 'Aidan', templateId: 'aidan', power: 200 }],
    });
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => screen.getByText('Aidan'));
    expect(document.querySelector('.battle-team-power__hero-parts')).toBeNull();
  });
});
