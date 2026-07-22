/**
 * Account-priority resolution for /api/init.
 *
 * The browser sends the last guest id it cached in localStorage (e.g. an old
 * local session "Rut"). If the SAME browser also holds a valid session token for
 * a REGISTERED account ("Afina"), that session must win — otherwise the stale
 * guest loads first and the guest branch even re-issues (overwrites) the session
 * token, silently logging the player out of their real account.
 *
 * This is a PURE selection: it only decides which id to load. It never merges,
 * copies, or transfers any data between accounts.
 */

/**
 * @param {string} bodyUserId       the id the client sent (cached guest id).
 * @param {{userId:string}|null} sessionAuth  result of resolveAuthUserId(req) — a
 *        verified session, or null when there is no valid token.
 * @param {{registered?:boolean}|null} sessionUser  the loaded user for
 *        sessionAuth.userId (null if it doesn't exist).
 * @returns {string} the userId /api/init should load.
 */
function pickInitUserId(bodyUserId, sessionAuth, sessionUser) {
  const sessionId = sessionAuth && sessionAuth.userId;
  if (
    sessionId
    && sessionId !== bodyUserId
    && sessionUser
    && sessionUser.registered === true
  ) {
    return sessionId;
  }
  return bodyUserId;
}

module.exports = { pickInitUserId };
