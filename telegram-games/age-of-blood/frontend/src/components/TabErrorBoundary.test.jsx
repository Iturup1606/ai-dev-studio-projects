import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TabErrorBoundary from './TabErrorBoundary';

const t = (key) => ({
  'tabError.title': 'Раздел временно недоступен',
  'tabError.text': 'Произошла ошибка в этом разделе.',
  'common.backHome': 'На главную',
}[key] || key);

function Bomb() {
  throw new Error('boom');
}

// Глушим console.error, чтобы краш ребёнка не засорял вывод теста.
beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe('TabErrorBoundary', () => {
  it('renders children when nothing throws', () => {
    render(<TabErrorBoundary t={t} onHome={() => {}}><p>ok</p></TabErrorBoundary>);
    expect(screen.getByText('ok')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows local fallback on child crash and resets via button', () => {
    const onHome = vi.fn();
    render(
      <TabErrorBoundary t={t} onHome={onHome}>
        <Bomb />
      </TabErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Раздел временно недоступен')).toBeInTheDocument();

    fireEvent.click(screen.getByText('На главную'));
    expect(onHome).toHaveBeenCalledTimes(1);
  });
});
