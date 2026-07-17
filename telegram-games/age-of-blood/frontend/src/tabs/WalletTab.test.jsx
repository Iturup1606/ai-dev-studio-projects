import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';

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

function renderWallet(user) {
  return render(
    <I18nProvider initialLocale="ru">
      <InfoProvider>
        <WalletProvider>
          <ShopProbe />
          <WalletTab userId="guest_90000001" user={user} solana={user?.solana || null} onUserUpdate={() => {}} />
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
});
