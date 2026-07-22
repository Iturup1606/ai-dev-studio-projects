import { describe, it, expect, beforeEach, vi } from 'vitest';

const apiMock = vi.fn(() => Promise.resolve({ ok: true }));
vi.mock('./api', () => ({ api: (...args) => apiMock(...args) }));

import { resetLocalSession, RESET_KEYS, KEPT_KEYS } from './resetSession';

describe('resetLocalSession', () => {
  beforeEach(() => {
    apiMock.mockClear();
    localStorage.clear();
    sessionStorage.clear();
    // Seed everything a real session would have.
    [...RESET_KEYS, ...KEPT_KEYS].forEach((k) => localStorage.setItem(k, `val:${k}`));
    sessionStorage.setItem('some_ephemeral', '1');
  });

  it('removes ALL auth/identity + account-scoped keys', async () => {
    await resetLocalSession({ userId: 'guest_90000001' });
    for (const k of RESET_KEYS) {
      expect(localStorage.getItem(k), `${k} must be cleared`).toBeNull();
    }
  });

  it('KEEPS device preferences (locale, fx, sound, config)', async () => {
    await resetLocalSession({ userId: 'guest_90000001' });
    for (const k of KEPT_KEYS) {
      expect(localStorage.getItem(k), `${k} must be kept`).toBe(`val:${k}`);
    }
  });

  it('clears sessionStorage', async () => {
    await resetLocalSession({ userId: 'guest_90000001' });
    expect(sessionStorage.getItem('some_ephemeral')).toBeNull();
  });

  it('best-effort unbinds the wallet for THIS account only', async () => {
    await resetLocalSession({ userId: 'guest_90000001' });
    expect(apiMock).toHaveBeenCalledWith('/api/wallet/unbind', { userId: 'guest_90000001' });
  });

  it('a failing unbind (deleted account) does not throw and still clears local state', async () => {
    apiMock.mockRejectedValueOnce(new Error('not found'));
    await expect(resetLocalSession({ userId: 'guest_gone' })).resolves.toBeUndefined();
    expect(localStorage.getItem('aob_session')).toBeNull();
  });

  it('the auth keys cover the session token and both canonical player ids', () => {
    ['aob_session', 'eradon_canonical_user_id', 'age_of_blood_user_id', 'eradon_guest_id', 'aob_guest_secret'].forEach((k) => {
      expect(RESET_KEYS).toContain(k);
    });
    // Device prefs must NOT be in the reset set.
    ['eradon_locale', 'aob_sound', 'aob_fx_quality'].forEach((k) => {
      expect(RESET_KEYS).not.toContain(k);
    });
  });
});
