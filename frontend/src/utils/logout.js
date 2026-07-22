import { api, setSessionToken } from './api';

/**
 * End the server session (revokes this token via sessionVersion) and clear the local
 * one. Progress and purchases live on the server and are NOT touched. Best-effort:
 * the local token is cleared even if the network call fails, so the player always
 * lands on the login screen.
 */
export async function logoutAccount() {
  try { await api('/api/auth/logout'); } catch { /* revoke is best-effort */ }
  setSessionToken(null);
}
