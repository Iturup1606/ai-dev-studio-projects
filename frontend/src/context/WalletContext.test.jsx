import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { WalletProvider, useWallet } from './WalletContext';

const ADDR_A = '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9Kg2A';
const ADDR_B = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';

function makeFakePhantom(initial) {
  let pk = initial;
  const listeners = {};
  return {
    isPhantom: true,
    get publicKey() { return pk ? { toString: () => pk } : null; },
    connect: vi.fn(async () => ({ publicKey: { toString: () => pk } })),
    disconnect: vi.fn(async () => { pk = null; }),
    on: (evt, cb) => { (listeners[evt] ||= []).push(cb); },
    removeListener: (evt, cb) => { listeners[evt] = (listeners[evt] || []).filter((f) => f !== cb); },
    // test helper: simulate the wallet switching its active account
    __emitAccountChanged(next) { pk = next; (listeners.accountChanged || []).forEach((cb) => cb(next ? { toString: () => next } : null)); },
    __setKey(next) { pk = next; },
  };
}

// Two independent consumers of the SAME provider — proves state is shared.
function Shop() {
  const w = useWallet();
  return <div data-testid="shop">{w.connected ? `shop:${w.walletAddress}` : 'shop:none'}</div>;
}
function WalletPage() {
  const w = useWallet();
  return (
    <div>
      <div data-testid="page">{w.connected ? `page:${w.walletAddress}` : 'page:none'}</div>
      <div data-testid="changed">{w.accountChanged ? `${w.accountChanged.oldAddress}->${w.accountChanged.newAddress}` : 'none'}</div>
      <button onClick={() => w.connect('phantom')}>connect</button>
      <button onClick={() => w.acceptAccountChange()}>accept</button>
      <button onClick={() => w.disconnect()}>disconnect</button>
      <div data-testid="active">{w.getActivePublicKey() || 'null'}</div>
    </div>
  );
}

function renderApp() {
  return render(
    <WalletProvider>
      <Shop />
      <WalletPage />
    </WalletProvider>,
  );
}

describe('WalletContext — one shared connection', () => {
  beforeEach(() => { window.phantom = { solana: makeFakePhantom(null) }; });
  afterEach(() => { delete window.phantom; delete window.solana; });

  it('a wallet connected once is visible to BOTH the shop and the wallet page', async () => {
    window.phantom.solana.__setKey(ADDR_A);
    renderApp();
    await act(async () => { fireEvent.click(screen.getByText('connect')); });
    expect(screen.getByTestId('shop').textContent).toBe(`shop:${ADDR_A}`);
    expect(screen.getByTestId('page').textContent).toBe(`page:${ADDR_A}`);
  });

  it('picks up an already-connected injected wallet on load (no reconnect)', async () => {
    window.phantom.solana.__setKey(ADDR_A);
    await act(async () => { renderApp(); });
    expect(screen.getByTestId('page').textContent).toBe(`page:${ADDR_A}`);
    expect(screen.getByTestId('shop').textContent).toBe(`shop:${ADDR_A}`);
  });

  it('disconnect clears the connection everywhere', async () => {
    window.phantom.solana.__setKey(ADDR_A);
    renderApp();
    await act(async () => { fireEvent.click(screen.getByText('connect')); });
    await act(async () => { fireEvent.click(screen.getByText('disconnect')); });
    expect(screen.getByTestId('shop').textContent).toBe('shop:none');
    expect(screen.getByTestId('page').textContent).toBe('page:none');
  });
});

describe('WalletContext — never auto-switch accounts', () => {
  beforeEach(() => { window.phantom = { solana: makeFakePhantom(null) }; });
  afterEach(() => { delete window.phantom; delete window.solana; });

  it('accountChanged surfaces old→new but does NOT change the confirmed address', async () => {
    window.phantom.solana.__setKey(ADDR_A);
    renderApp();
    await act(async () => { fireEvent.click(screen.getByText('connect')); });
    // Wallet switches its active account.
    await act(async () => { window.phantom.solana.__emitAccountChanged(ADDR_B); });
    // Confirmed address is UNCHANGED; the change is surfaced for confirmation.
    expect(screen.getByTestId('page').textContent).toBe(`page:${ADDR_A}`);
    expect(screen.getByTestId('changed').textContent).toBe(`${ADDR_A}->${ADDR_B}`);
    // The live active key now differs from the confirmed one (pre-buy guard relies on this).
    expect(screen.getByTestId('active').textContent).toBe(ADDR_B);
  });

  it('the new account is bound ONLY after explicit confirmation', async () => {
    window.phantom.solana.__setKey(ADDR_A);
    renderApp();
    await act(async () => { fireEvent.click(screen.getByText('connect')); });
    await act(async () => { window.phantom.solana.__emitAccountChanged(ADDR_B); });
    await act(async () => { fireEvent.click(screen.getByText('accept')); });
    expect(screen.getByTestId('page').textContent).toBe(`page:${ADDR_B}`);
    expect(screen.getByTestId('changed').textContent).toBe('none');
  });
});
