import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';

// AuthGate calls api() only on user actions, never on mount — mock it to be safe.
vi.mock('../utils/api.js', async () => {
  const actual = await vi.importActual('../utils/api.js');
  return { ...actual, api: vi.fn(() => Promise.resolve({})) };
});

import AuthGate from './AuthGate';
import { I18nProvider } from '../i18n';

function renderGate(props) {
  return render(
    <I18nProvider initialLocale="en">
      <AuthGate onAuthed={() => {}} {...props} />
    </I18nProvider>
  );
}

describe('AuthGate — login-only entry', () => {
  afterEach(() => { localStorage.clear(); sessionStorage.clear(); });

  it('shows the full login-only surface: login, register, guest, forgot, remember', () => {
    renderGate();
    expect(screen.getByRole('button', { name: 'Login' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play as guest' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forgot password?' })).toBeInTheDocument();
    expect(screen.getByText(/Remember me on this device/)).toBeInTheDocument();
  });

  it('surfaces a session-ended reason banner', () => {
    renderGate({ reason: 'SESSION_REVOKED' });
    expect(screen.getByText(/Your session ended/)).toBeInTheDocument();
  });

  it('shows the deleted-account reason', () => {
    renderGate({ reason: 'ACCOUNT_NOT_FOUND' });
    expect(screen.getByText(/no longer exists/)).toBeInTheDocument();
  });

  it('renders the login surface in Russian when locale=ru', () => {
    render(
      <I18nProvider initialLocale="ru">
        <AuthGate onAuthed={() => {}} />
      </I18nProvider>
    );
    expect(screen.getByRole('button', { name: 'Вход' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Регистрация' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Играть как гость' })).toBeInTheDocument();
  });
});
