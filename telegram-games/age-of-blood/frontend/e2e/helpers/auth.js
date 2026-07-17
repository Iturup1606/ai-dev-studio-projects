// Guest bootstrap for E2E. The auth gate is email/password now, but a guest
// session is still mintable via /api/init (AUTH_ALLOW_GUEST=1 on the test
// backend). We fetch a real session token over the API, then seed the exact
// localStorage keys the app reads so GameApp mounts already authenticated.
// No credentials, no real payments, no ADMIN key involved.

const API = 'http://127.0.0.1:3001';

export async function bootstrapGuest(page, request, { nick = 'E2E Player', seed, onboarding = true } = {}) {
  const clientId = `guest_e2e_${seed || Math.floor(Math.random() * 1e9)}`;
  const deviceId = `dev-e2e-${seed || clientId}`;

  // createGuest:true is required by the auth gate to mint a fresh guest — the
  // login-only rework stopped silently creating one from a bare userId.
  const res = await request.post(`${API}/api/init`, {
    data: { userId: clientId, deviceId, createGuest: true, profile: { first_name: nick } },
  });
  if (!res.ok()) throw new Error(`guest /api/init failed: ${res.status()}`);
  const data = await res.json();
  const mintedId = data.user?.id || data.userId || clientId;

  await page.addInitScript((s) => {
    localStorage.setItem('aob_session', s.session);
    localStorage.setItem('aob_guest_secret', s.secret || '');
    localStorage.setItem('aob_guest_device', s.deviceId);
    localStorage.setItem('eradon_canonical_user_id', s.id);
    localStorage.setItem('eradon_canonical_user_id_v2', s.id);
    localStorage.setItem('eradon_guest_id', s.id);
    localStorage.setItem('eradon_nick', s.nick);
    if (s.onboarding) localStorage.setItem('eradon_onboarding_v1', 'done');
    else localStorage.removeItem('eradon_onboarding_v1');
  }, { session: data.sessionToken, secret: data.guestSecret, deviceId, id: mintedId, nick, onboarding });

  return { userId: mintedId, deviceId };
}

export async function dismissOverlays(page) {
  // Daily-login reward sheet pops on load and intercepts clicks — claim/close it.
  const daily = page.locator('.daily-login-overlay');
  if (await daily.isVisible({ timeout: 3000 }).catch(() => false)) {
    const claim = daily.getByRole('button', { name: /забрать|claim|получить|ок|отлично/i }).first();
    if (await claim.isVisible({ timeout: 1500 }).catch(() => false)) await claim.click().catch(() => {});
    if (await daily.isVisible().catch(() => false)) {
      await daily.click({ position: { x: 8, y: 8 } }).catch(() => {}); // backdrop → onClose
    }
    await daily.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }

  const welcome = page.locator('.welcome-tickets-sheet');
  if (await welcome.isVisible({ timeout: 3000 }).catch(() => false)) {
    const tickets = page.locator('.welcome-ticket:not(.welcome-ticket-opened)');
    while ((await tickets.count()) > 0) { await tickets.first().click(); await page.waitForTimeout(120); }
    const startBtn = page.getByRole('button', { name: /начать путь|start/i });
    if (await startBtn.isVisible({ timeout: 2000 }).catch(() => false)) await startBtn.click();
  }
  const guide = page.getByTestId('onboarding-guide');
  if (await guide.isVisible({ timeout: 1500 }).catch(() => false)) {
    const skip = guide.getByRole('button', { name: /пропустить|skip/i });
    if (await skip.isVisible().catch(() => false)) await skip.click();
  }
}

/** Attach console-error + failed-request + bad-image collectors to a page. */
export function collectProblems(page) {
  const problems = { consoleErrors: [], failedRequests: [], badImages: [] };
  page.on('console', (m) => { if (m.type() === 'error') problems.consoleErrors.push(m.text()); });
  page.on('requestfailed', (r) => problems.failedRequests.push(`${r.failure()?.errorText} ${r.url()}`));
  page.on('response', (r) => {
    const u = r.url();
    if (r.status() >= 400) {
      if (/\.(png|webp|jpg|jpeg|svg|gif)(\?|$)/i.test(u)) problems.badImages.push(`${r.status()} ${u}`);
      else if (u.includes('/api/')) problems.failedRequests.push(`${r.status()} ${u}`);
    }
  });
  return problems;
}
