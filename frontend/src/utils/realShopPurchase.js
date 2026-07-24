import { api } from './api';
import { normalizeAppError } from './gameFormat';
import { sendRealShopPayment } from './solanaPay';
import { openInExternalBrowser, openInPhantom, mobilePaymentStrategy } from './solanaWallet';

/**
 * Единый безопасный флоу real-money покупки (та же логика, что в RealShopPanel):
 * подтверждение платящего адреса → createOrder → sendRealShopPayment (открывает
 * Phantom/Backpack/Solflare) → guard'ы смены/несовпадения аккаунта → confirm.
 * Используется магазином и вкладкой лимит-оффера, чтобы не плодить два пути на деньги.
 *
 * cb: { onBusy(id|null), onError(msg), onStatus(msg), onSuccess({granted,currency}), onUserUpdate(user) }
 */
export async function runRealShopPurchase({ productId, productName, currency = 'USDC', userId, wallet, isDryRun, t, cb = {} }) {
  const name = productName || productId;
  let confirmedAddr = wallet.walletAddress || null;

  if (!isDryRun && !wallet.connected) {
    const strategy = mobilePaymentStrategy();
    if (strategy === 'open_in_browser') { openInExternalBrowser(window.location.href); return; }
    if (strategy === 'open_in_phantom') { openInPhantom(window.location.href); return; }
    try {
      const res = await wallet.handleConnect(wallet.providerId || 'phantom');
      confirmedAddr = res?.publicKey || confirmedAddr;
    } catch { return; }
  }

  // Подтверждение, КАКОЙ кошелёк платит — как в магазине.
  if (!isDryRun && confirmedAddr) {
    const ok = window.confirm(t('shop.buyConfirm', {
      gameId: userId, product: name, currency,
      provider: wallet.providerId || 'wallet', address: wallet.shorten(confirmedAddr),
    }));
    if (!ok) return;
  }

  cb.onBusy?.(productId);
  cb.onError?.('');
  try {
    const orderData = await api('/api/real-shop/orders', { userId, productId, currency });
    const { order, payment } = orderData;
    let signature = null;
    let fromAddress = wallet.walletAddress || null;

    if (isDryRun || payment?.dryRun) {
      if (!wallet.connected) { await wallet.handleConnect(wallet.providerId || 'phantom'); fromAddress = wallet.walletAddress; }
    } else {
      if (wallet.accountChanged) { cb.onError?.(t('shop.walletAccountChanged')); return; }
      const activeKey = wallet.getActivePublicKey?.();
      if (wallet.walletAddress && activeKey && activeKey !== wallet.walletAddress) {
        cb.onError?.(t('shop.walletAccountMismatch', { confirmed: wallet.shorten(wallet.walletAddress), active: wallet.shorten(activeKey) }));
        return;
      }
      const paid = await sendRealShopPayment(payment, { providerId: wallet.providerId, userId, orderId: order.orderId });
      signature = paid.signature;
      fromAddress = paid.fromAddress;
      if (wallet.walletAddress && fromAddress && fromAddress !== wallet.walletAddress) {
        cb.onError?.(t('shop.walletPaidFromWrong', { from: wallet.shorten(fromAddress), expected: wallet.shorten(wallet.walletAddress) }));
        return;
      }
    }

    cb.onStatus?.(t('shop.paidConfirming'));
    const result = await api(`/api/real-shop/orders/${encodeURIComponent(order.orderId)}/confirm`, {
      userId, txSignature: signature, walletAddress: fromAddress, dryRun: isDryRun || payment?.dryRun,
    });
    cb.onStatus?.('');
    if (result.ok === false || result.stage === 'reconcile_pending') {
      cb.onError?.(result.statusMessage || t('shop.paidPending'));
      return;
    }
    if (result.user && cb.onUserUpdate) cb.onUserUpdate(result.user);
    cb.onSuccess?.({ granted: result.granted, currency, signature: result.txSignature || signature, dryRun: result.dryRun });
    wallet.refreshConnected?.();
  } catch (e) {
    cb.onError?.(normalizeAppError(e));
  } finally {
    cb.onBusy?.(null);
  }
}
