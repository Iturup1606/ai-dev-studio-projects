import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Control the Telegram WebView signal (isTelegramWebView reads WebApp.initData).
vi.mock('../platform', () => ({ WebApp: { initData: '' } }));
import { WebApp } from '../platform';

import {
  phantomBrowseDeeplink,
  isInPhantomBrowser,
  mobilePaymentStrategy,
  openInPhantom,
  getWalletLaunchContext,
} from './solanaWallet';

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36';
const PHANTOM = `${IPHONE_SAFARI} Phantom/1.0`;
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

function setUA(ua) {
  Object.defineProperty(global.navigator, 'userAgent', { get: () => ua, configurable: true });
}
function setPhantomProvider(on) {
  if (on) global.window.phantom = { solana: { isPhantom: true } };
  else { delete global.window.phantom; delete global.window.solana; }
}

beforeEach(() => {
  WebApp.initData = '';
  setPhantomProvider(false);
  setUA(DESKTOP);
});
afterEach(() => { vi.restoreAllMocks(); });

describe('phantom deep link', () => {
  it('builds the official Phantom universal link preserving the current route', () => {
    const dl = phantomBrowseDeeplink('https://ageofblood.net/shop?x=1');
    expect(dl.startsWith('https://phantom.app/ul/browse/')).toBe(true);
    expect(dl).toContain(encodeURIComponent('https://ageofblood.net/shop?x=1'));
    // never the bare download site as the primary target
    expect(dl).not.toContain('phantom.app/download');
  });
});

describe('isInPhantomBrowser', () => {
  it('detects Phantom in-app browser via user agent', () => {
    setUA(PHANTOM);
    expect(isInPhantomBrowser()).toBe(true);
  });
  it('detects the injected phantom provider on mobile', () => {
    setUA(IPHONE_SAFARI);
    setPhantomProvider(true);
    expect(isInPhantomBrowser()).toBe(true);
  });
  it('is false on a plain mobile browser without Phantom', () => {
    setUA(IPHONE_SAFARI);
    expect(isInPhantomBrowser()).toBe(false);
  });
});

describe('mobilePaymentStrategy', () => {
  it('pays in place when already inside Phantom (no re-redirect)', () => {
    setUA(PHANTOM);
    expect(mobilePaymentStrategy()).toBe('injected');
  });
  it('opens the Phantom app on iPhone Safari without a provider', () => {
    setUA(IPHONE_SAFARI);
    expect(mobilePaymentStrategy()).toBe('open_in_phantom');
  });
  it('opens the Phantom app on iPhone Chrome without a provider', () => {
    setUA(IPHONE_CHROME);
    expect(mobilePaymentStrategy()).toBe('open_in_phantom');
  });
  it('opens the Phantom app on Android without a provider', () => {
    setUA(ANDROID);
    expect(mobilePaymentStrategy()).toBe('open_in_phantom');
  });
  it('breaks out of a Telegram WebView', () => {
    setUA(IPHONE_SAFARI);
    WebApp.initData = 'tgdata';
    expect(mobilePaymentStrategy()).toBe('open_in_browser');
  });
  it('uses the injected wallet on desktop', () => {
    setUA(DESKTOP);
    setPhantomProvider(true);
    expect(mobilePaymentStrategy()).toBe('injected');
  });
});

describe('openInPhantom', () => {
  it('does NOT redirect when already inside Phantom', () => {
    setUA(PHANTOM);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    expect(openInPhantom('https://ageofblood.net/shop')).toBe('already_in_phantom');
    expect(click).not.toHaveBeenCalled();
  });
  it('opens the app via a synchronous user-gesture anchor on mobile', () => {
    setUA(IPHONE_SAFARI);
    let clickedHref = null;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function onClick() { clickedHref = this.href; });
    expect(openInPhantom('https://ageofblood.net/shop')).toBe('opened');
    expect(click).toHaveBeenCalledTimes(1);
    expect(clickedHref).toContain('phantom.app/ul/browse');
    expect(clickedHref).toContain(encodeURIComponent('https://ageofblood.net/shop'));
  });
});

describe('getWalletLaunchContext', () => {
  it('flags iPhone Safari', () => {
    setUA(IPHONE_SAFARI);
    const c = getWalletLaunchContext();
    expect(c.ios).toBe(true);
    expect(c.safari).toBe(true);
    expect(c.inPhantom).toBe(false);
    expect(c.telegram).toBe(false);
  });
  it('flags iPhone Chrome', () => {
    setUA(IPHONE_CHROME);
    expect(getWalletLaunchContext().chrome).toBe(true);
  });
  it('flags Telegram', () => {
    setUA(IPHONE_SAFARI);
    WebApp.initData = 'tgdata';
    expect(getWalletLaunchContext().telegram).toBe(true);
  });
});
