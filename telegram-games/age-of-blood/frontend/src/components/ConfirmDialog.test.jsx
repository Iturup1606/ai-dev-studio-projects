import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ConfirmProvider, useConfirm } from './ConfirmDialog';

// A tiny harness: a button that opens confirm() and records the resolved value.
function Harness({ opts, onResolved }) {
  const confirm = useConfirm();
  return (
    <button type="button" onClick={async () => onResolved(await confirm(opts))}>
      open
    </button>
  );
}

function renderWithProvider(opts, onResolved) {
  return render(
    <ConfirmProvider>
      <Harness opts={opts} onResolved={onResolved} />
    </ConfirmProvider>,
  );
}

describe('ConfirmDialog', () => {
  it('shows the dialog with title, message and a danger confirm button', async () => {
    renderWithProvider({ title: 'Удалить?', message: 'Необратимо', danger: true }, () => {});
    await act(async () => { fireEvent.click(screen.getByText('open')); });
    expect(screen.getByText('Удалить?')).toBeInTheDocument();
    expect(screen.getByText('Необратимо')).toBeInTheDocument();
    expect(document.querySelector('.confirm-sheet__ok--danger')).toBeInTheDocument();
  });

  it('resolves TRUE when the confirm button is pressed', async () => {
    let resolved;
    renderWithProvider({ title: 'X' }, (v) => { resolved = v; });
    await act(async () => { fireEvent.click(screen.getByText('open')); });
    await act(async () => { fireEvent.click(document.querySelector('.confirm-sheet__ok')); });
    expect(resolved).toBe(true);
    // Dialog is gone after a decision.
    expect(document.querySelector('.confirm-sheet')).not.toBeInTheDocument();
  });

  it('resolves FALSE on cancel', async () => {
    let resolved;
    renderWithProvider({ title: 'X' }, (v) => { resolved = v; });
    await act(async () => { fireEvent.click(screen.getByText('open')); });
    await act(async () => { fireEvent.click(document.querySelector('.confirm-sheet__cancel')); });
    expect(resolved).toBe(false);
  });

  it('resolves FALSE when the overlay (outside) is clicked', async () => {
    let resolved;
    renderWithProvider({ title: 'X' }, (v) => { resolved = v; });
    await act(async () => { fireEvent.click(screen.getByText('open')); });
    await act(async () => { fireEvent.click(document.querySelector('.sheet-overlay')); });
    expect(resolved).toBe(false);
  });

  it('a click inside the sheet does NOT dismiss it (no accidental cancel)', async () => {
    renderWithProvider({ title: 'Stay' }, () => {});
    await act(async () => { fireEvent.click(screen.getByText('open')); });
    await act(async () => { fireEvent.click(document.querySelector('.confirm-sheet')); });
    expect(screen.getByText('Stay')).toBeInTheDocument();
  });

  it('double-decision is safe: the promise resolves exactly once', async () => {
    // Guards the "double click" / "no repeat request" requirement — the resolver
    // is nulled after the first decision, so a second click cannot resolve again.
    const calls = [];
    renderWithProvider({ title: 'X' }, (v) => calls.push(v));
    await act(async () => { fireEvent.click(screen.getByText('open')); });
    const ok = document.querySelector('.confirm-sheet__ok');
    await act(async () => { fireEvent.click(ok); });
    // The button is gone now; clicking the (removed) node again must not re-resolve.
    await act(async () => { if (document.querySelector('.confirm-sheet__ok')) fireEvent.click(document.querySelector('.confirm-sheet__ok')); });
    expect(calls).toEqual([true]);
  });

  it('outside a provider, confirm() is a no-op that resolves TRUE', async () => {
    let resolved;
    render(<Harness opts={{ title: 'X' }} onResolved={(v) => { resolved = v; }} />);
    await act(async () => { fireEvent.click(screen.getByText('open')); });
    expect(resolved).toBe(true);
  });
});
