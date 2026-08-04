import { api } from './api';
import { normalizeAppError } from './gameFormat';
import { sendRealShopPayment, rpcProxyUrl } from './solanaPay';
import { openInExternalBrowser, openInPhantom, mobilePaymentStrategy } from './solanaWallet';
import {
  fetchWalletFunds,
  evaluatePaymentOptions,
  usdcNeededRaw,
  solNeededLamports,
} from './walletFunds';
import { payProblemText } from './payProblemText';

/**
 * Единый безопасный флоу real-money покупки (та же логика, что в RealShopPanel):
 * подтверждение платящего адреса → предпроверка баланса → createOrder →
 * sendRealShopPayment (открывает Phantom/Backpack/Solflare) → guard'ы смены/
 * несовпадения аккаунта → confirm.
 * Используется магазином и вкладкой лимит-оффера, чтобы не плодить два пути на деньги.
 *
 * ВАЛЮТА ОБЯЗАТЕЛЬНА. Раньше здесь стоял дефолт 'USDC', и экран, забывший
 * передать выбор игрока, молча платил USDC — именно так лимит-оффер и остался
 * без выбора валюты после 22bcf2d. Пусть лучше упадёт на разработке, чем у
 * игрока с балансом в SOL.
 *
 * cb: { onBusy(id|null), onError(msg), onStatus(msg), onSuccess({granted,currency}), onUserUpdate(user) }
 */
export async function runRealShopPurchase({
  productId, productName, currency, userId, wallet, isDryRun, t, cb = {},
  // Для предпроверки баланса ДО создания заказа (как в магазине). Без них
  // предпроверка пропускается — гейт /simulate на сервере остаётся.
  priceUsd = null, solUsdPrice = null, usdcMint = null, currencies = null,
}) {
  if (!currency) throw new Error('runRealShopPurchase: currency обязателен (USDC | SOL)');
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
    // Предпроверка ДО создания заказа: не заводим заказ, который этот кошелёк
    // не сможет оплатить (иначе в KV копятся «pending» без шанса на оплату, а
    // игрок узнаёт о проблеме только из симуляции). Балансы читаются
    // ОДИНОЧНЫМИ RPC-вызовами — тариф Helius отклоняет JSON-RPC батчи
    // (см. fetchWalletFunds).
    if (!isDryRun && priceUsd > 0 && usdcMint && confirmedAddr) {
      const funds = await fetchWalletFunds({
        owner: confirmedAddr, usdcMint, rpcUrl: rpcProxyUrl(),
      }).catch(() => null);
      const options = evaluatePaymentOptions({
        funds,
        usdcNeeded: usdcNeededRaw(priceUsd),
        solNeeded: solNeededLamports(priceUsd, solUsdPrice),
        currencies: currencies || ['USDC', 'SOL'],
      });
      const chosen = currency === 'SOL' ? options.sol : options.usdc;
      if (options.known && chosen && !chosen.available) {
        const problem = payProblemText(t, {
          currency,
          options,
          usdcNeed: usdcNeededRaw(priceUsd),
          solNeed: solNeededLamports(priceUsd, solUsdPrice),
        });
        cb.onError?.(problem.text);
        cb.onPayAlternative?.(problem.alternative);
        return;
      }
    }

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
