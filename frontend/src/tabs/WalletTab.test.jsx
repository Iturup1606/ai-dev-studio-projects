import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';

// api is called by WalletTab (bind/unbind) and by Web3TokenPanel on mount.
vi.mock('../utils/api', async () => {
  const actual = await vi.importActual('../utils/api');
  return { ...actual, api: vi.fn(() => Promise.resolve({})) };
});
// Force the "no injected wallet on mobile" branch off for deterministic tests.
vi.mock('../utils/solanaWallet', async () => {
  const actual = await vi.importActual('../utils/solanaWallet');
  return { ...actual, isMobileDevice: () => false, hasInjectedWallet: () => true };
});

import { api } from '../utils/api';
import WalletTab from './WalletTab';
import { WalletProvider, useWallet } from '../context/WalletContext';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';

const ADDR = '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9Kg2A';

function fakePhantom(pk) {
  const listeners = {};
  return {
    isPhantom: true,
    get publicKey() { return pk ? { toString: () => pk } : null; },
    connect: vi.fn(async () => ({ publicKey: { toString: () => pk } })),
    disconnect: vi.fn(async () => {}),
    signMessage: vi.fn(async () => ({ signature: new Uint8Array(64) })),
    on: (e, cb) => { (listeners[e] ||= []).push(cb); },
    removeListener: () => {},
    __emit: (next) => { pk = next; (listeners.accountChanged || []).forEach((cb) => cb(next ? { toString: () => next } : null)); },
  };
}

// A shop-side consumer of the SAME context, to prove both show one address.
function ShopProbe() {
  const w = useWallet();
  return <div data-testid="shop">{w.connected ? w.walletAddress : 'none'}</div>;
}

function renderWallet(user, onUserUpdate = () => {}) {
  return render(
    <I18nProvider initialLocale="ru">
      <InfoProvider>
        <WalletProvider>
          <ShopProbe />
          <WalletTab userId="guest_90000001" user={user} solana={user?.solana || null} onUserUpdate={onUserUpdate} />
        </WalletProvider>
      </InfoProvider>
    </I18nProvider>,
  );
}

describe('WalletTab', () => {
  beforeEach(() => { window.phantom = { solana: fakePhantom(null) }; });
  afterEach(() => { delete window.phantom; delete window.solana; vi.clearAllMocks(); });

  it('a connected wallet shows the SAME address in the shop probe and the wallet card', async () => {
    window.phantom.solana = fakePhantom(ADDR);
    await act(async () => { renderWallet({ boundWallet: null }); });
    expect(screen.getByTestId('shop').textContent).toBe(ADDR);
    expect(document.querySelector('.wallet-card__addr').textContent).toContain('4Xqq');
  });

  it('connected but not yet bound → shows the confirm-binding action', async () => {
    window.phantom.solana = fakePhantom(ADDR);
    await act(async () => { renderWallet({ boundWallet: null }); });
    expect(document.querySelector('.wallet-card--pending')).toBeTruthy();
    expect(screen.getByText(/Подтвердить привязку/)).toBeInTheDocument();
  });

  it('connected AND bound-matching → confirmed status + full action buttons', async () => {
    window.phantom.solana = fakePhantom(ADDR);
    await act(async () => { renderWallet({ boundWallet: { address: ADDR, providerId: 'phantom' } }); });
    expect(document.querySelector('.wallet-card--ok')).toBeTruthy();
    expect(screen.getByText('Подключён и подтверждён')).toBeInTheDocument();
    // Copy / Open / Change / Disconnect all present.
    ['Скопировать', 'Открыть', 'Сменить', 'Отключить'].forEach((label) => {
      expect(screen.getByText(label)).toBeInTheDocument();
    });
    // No confirm-binding when already bound.
    expect(screen.queryByText(/Подтвердить привязку/)).toBeNull();
  });

  it('an account switch shows the warning banner with old/new and does not auto-bind', async () => {
    window.phantom.solana = fakePhantom(ADDR);
    await act(async () => { renderWallet({ boundWallet: { address: ADDR, providerId: 'phantom' } }); });
    const NEW = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
    await act(async () => { window.phantom.solana.__emit(NEW); });
    expect(document.querySelector('.wallet-card--warn')).toBeTruthy();
    expect(screen.getByText(/В кошельке выбран другой аккаунт/)).toBeInTheDocument();
    // Confirmed address unchanged in the shop probe (no silent switch).
    expect(screen.getByTestId('shop').textContent).toBe(ADDR);
  });

  it('renders a "not connected" card when no wallet is present', async () => {
    delete window.phantom;
    await act(async () => { renderWallet({ boundWallet: null }); });
    expect(document.querySelector('.wallet-card')).toBeTruthy();
    // No connected address is shown.
    expect(screen.getByTestId('shop').textContent).toBe('none');
  });

  describe('confirmBinding', () => {
    const clickConfirm = async () => {
      await act(async () => { fireEvent.click(screen.getByText('Подтвердить привязку')); });
    };

    it('sends ONLY the signed fields — no userId or server-computed data', async () => {
      window.phantom.solana = fakePhantom(ADDR);
      api.mockImplementation((url) => (url === '/api/wallet/bind'
        ? Promise.resolve({ ok: true, user: { boundWallet: { address: ADDR } } })
        : Promise.resolve({})));
      await act(async () => { renderWallet({ boundWallet: null }); });
      await clickConfirm();
      const call = api.mock.calls.find((c) => c[0] === '/api/wallet/bind');
      expect(call).toBeTruthy();
      expect(Object.keys(call[1]).sort()).toEqual(['providerId', 'signature', 'timestamp', 'walletAddress']);
      // Explicitly: none of the forbidden / server-derived fields leak.
      ['userId', 'playerId', 'result', 'boundAt', 'status', 'user'].forEach((k) => {
        expect(call[1]).not.toHaveProperty(k);
      });
    });

    it('clears loading and surfaces the errorCode on a bind error (button never stuck)', async () => {
      window.phantom.solana = fakePhantom(ADDR);
      const err = new Error('bad'); err.meta = { error: 'Недопустимые поля: userId', code: 'UNEXPECTED_FIELDS' };
      api.mockImplementation((url) => (url === '/api/wallet/bind' ? Promise.reject(err) : Promise.resolve({})));
      await act(async () => { renderWallet({ boundWallet: null }); });
      await clickConfirm();
      expect(screen.queryByText('Подтверждаем…')).toBeNull();
      expect(screen.getByText('Подтвердить привязку')).toBeInTheDocument();
      expect(screen.getByText(/UNEXPECTED_FIELDS/)).toBeInTheDocument();
    });

    it('clears loading when the user declines the signature', async () => {
      window.phantom.solana = fakePhantom(ADDR);
      window.phantom.solana.signMessage = vi.fn(async () => { throw new Error('User rejected the request'); });
      api.mockImplementation(() => Promise.resolve({}));
      await act(async () => { renderWallet({ boundWallet: null }); });
      await clickConfirm();
      expect(screen.queryByText('Подтверждаем…')).toBeNull();
      expect(screen.getByText('Подтвердить привязку')).toBeInTheDocument();
      // Never reached the server with an unsigned request.
      expect(api.mock.calls.some((c) => c[0] === '/api/wallet/bind')).toBe(false);
    });

    it('times out a hung signature request and clears loading', async () => {
      window.phantom.solana = fakePhantom(ADDR);
      window.phantom.solana.signMessage = vi.fn(() => new Promise(() => {})); // never settles
      api.mockImplementation(() => Promise.resolve({}));
      await act(async () => { renderWallet({ boundWallet: null }); });
      vi.useFakeTimers();
      try {
        await clickConfirm();
        await act(async () => { await vi.advanceTimersByTimeAsync(90 * 1000); });
      } finally {
        vi.useRealTimers();
      }
      expect(screen.queryByText('Подтверждаем…')).toBeNull();
      expect(screen.getByText('Подтвердить привязку')).toBeInTheDocument();
      expect(api.mock.calls.some((c) => c[0] === '/api/wallet/bind')).toBe(false);
    });

    it('updates the UI immediately on success via onUserUpdate (no reload)', async () => {
      window.phantom.solana = fakePhantom(ADDR);
      api.mockImplementation((url) => (url === '/api/wallet/bind'
        ? Promise.resolve({ ok: true, boundWallet: { address: ADDR, providerId: 'phantom' }, user: { boundWallet: { address: ADDR, providerId: 'phantom' } } })
        : Promise.resolve({})));
      const onUserUpdate = vi.fn();
      await act(async () => { renderWallet({ boundWallet: null }, onUserUpdate); });
      await clickConfirm();
      expect(onUserUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ boundWallet: expect.objectContaining({ address: ADDR }) }),
      );
    });
  });
});
