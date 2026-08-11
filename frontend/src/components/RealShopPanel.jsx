import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../utils/api';
import { isTG, openStarsInvoice } from '../platform';
import { normalizeAppError } from '../utils/gameFormat';
import { useMainnetWallet } from '../hooks/useMainnetWallet';
import { usePaymentCurrency } from '../hooks/usePaymentCurrency';
import { sendRealShopPayment, rpcProxyUrl } from '../utils/solanaPay';
import { openInExternalBrowser, openInPhantom, mobilePaymentStrategy } from '../utils/solanaWallet';
import { shopBannerImage } from '../utils/imageAssets';
import { payProblemText } from '../utils/payProblemText';
import {
  fetchWalletFunds,
  evaluatePaymentOptions,
  usdcNeededRaw,
  solNeededLamports,
  formatSol,
  formatUsdc,
  FEE_BUFFER_LAMPORTS,
} from '../utils/walletFunds';

/** Category → promo banner key (only categories that ship a banner). */
const SECTION_BANNER = {
  starter: 'starter',
  season_pass: 'seasonPass',
  battle_pass: 'battlePass',
  founder: 'founder',
};
import RealShopPurchaseSuccess from './RealShopPurchaseSuccess';
import RealShopRow from './RealShopRow';
import MyOrdersPanel from './MyOrdersPanel';
import { useI18n } from '../i18n';
import './RealShopPanel.css';

const SECTION_ORDER = ['starter', 'diamonds', 'season_pass', 'chests', 'resources', 'vip', 'battle_pass', 'cosmetics', 'founder', 'orders'];

// Окно ожидания вебхука Stars после закрытия инвойса: 6 попыток reconcile с
// нарастающей паузой (суммарно ~50с) — вебхук может прийти позже, чем закрылся
// openInvoice. Цикл прерывается сразу при первом успехе.
const STARS_RECONCILE_DELAYS_MS = [2000, 3000, 5000, 8000, 12000, 20000];

/** Section headings live in the shop dictionary, keyed by category id. */
const sectionLabel = (t, id, inTelegram = false) => {
  // В Telegram часть лейблов отличается (Stars вместо USDC/SOL): берём ключ
  // shop.cat.<id>Tg, если он есть, иначе обычный.
  if (inTelegram) {
    const tgKey = `shop.cat.${id}Tg`;
    const tg = t(tgKey);
    if (tg !== tgKey) return tg;
  }
  const key = `shop.cat.${id}`;
  const s = t(key);
  return s === key ? id : s;
};

export default function RealShopPanel({ userId, onUserUpdate, purchasedIds = [], userCrystals = 0, lordLevel = 1, onNavigate }) {
  const { t } = useI18n();
  // Внутри Telegram — витрина Stars (без крипто/кошелька); снаружи — как раньше.
  const inTelegram = useMemo(() => isTG(), []);
  const wallet = useMainnetWallet();
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [solUsdPrice, setSolUsdPrice] = useState(null);
  const [status, setStatus] = useState('');
  // Балансы кошелька: null — ещё не проверяли, { ok:false } — RPC недоступен
  // (тогда ничего не запрещаем, гейт /simulate остаётся).
  const [funds, setFunds] = useState(null);
  const [fundsChecking, setFundsChecking] = useState(false);
  const [payAlternative, setPayAlternative] = useState(null);

  const minLordLevel = catalog?.minLordLevel || 3;
  const purchaseLocked = (lordLevel || 1) < minLordLevel;
  const lockMessage = t('shop.locked', { level: minLordLevel });
  const [buyingId, setBuyingId] = useState(null);
  const [purchaseSuccess, setPurchaseSuccess] = useState(null);
  const [error, setError] = useState('');
  // Stars: пока ждём вебхук — не ошибка, отдельное "процессное" состояние со
  // спиннером; если окно ожидания истекло — товар для ручной кнопки recheck.
  const [starsWaiting, setStarsWaiting] = useState(null);
  const [starsRetryProduct, setStarsRetryProduct] = useState(null);

  // Размонтирование во время ожидания reconcile не должно ни звать setState,
  // ни продолжать цикл — иначе бьём API впустую по закрытому экрану.
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  const sections = useMemo(() => {
    const products = catalog?.products || [];
    const byCat = {};
    products.forEach((p) => {
      if (!byCat[p.category]) byCat[p.category] = [];
      byCat[p.category].push(p);
    });
    return SECTION_ORDER
      .filter((id) => id === 'orders' || byCat[id]?.length)
      .map((id) => (id === 'orders'
        // «Мои заказы» — всегда последняя секция, даже когда заказов ещё нет.
        ? { id, label: t('shop.orders.title'), products: [], isOrders: true }
        : {
          id,
          label: sectionLabel(t, id, inTelegram),
          products: byCat[id],
          paymentType: byCat[id][0]?.paymentType || 'crystals',
        }));
  }, [catalog, t, inTelegram]);

  const hasCryptoProducts = useMemo(
    () => !inTelegram && (catalog?.products || []).some((p) => p.paymentType === 'crypto'),
    [catalog, inTelegram],
  );

  const solSelectable = (catalog?.currencies || []).includes('SOL');

  // Keep the displayed "≈ X SOL" rate fresh — poll the live SOL/USD every 60s.
  // The actual charge always uses a freshly-locked rate at order creation; this
  // is display only, so a failed poll just keeps the last value.
  useEffect(() => {
    if (!catalog?.paymentsReady || !hasCryptoProducts || !solSelectable) return undefined;
    let alive = true;
    const tick = async () => {
      try {
        const r = await api('/api/real-shop/sol-price');
        if (alive && r?.solUsdPrice) setSolUsdPrice(r.solUsdPrice);
      } catch { /* keep last known rate */ }
    };
    const id = setInterval(tick, 60000);
    return () => { alive = false; clearInterval(id); };
  }, [catalog?.paymentsReady, hasCryptoProducts, solSelectable]);

  const shopCurrencies = useMemo(
    () => (catalog?.currencies?.length ? catalog.currencies : ['USDC', 'SOL']),
    [catalog],
  );

  // Самый дешёвый крипто-товар — база для умного дефолта валюты. Доступность
  // КАЖДОГО товара считается отдельно (см. paymentOptionsFor в списке).
  const cheapestCryptoUsd = useMemo(() => {
    const prices = (catalog?.products || [])
      .filter((p) => p.paymentType === 'crypto' && p.finalPriceUsd > 0)
      .map((p) => p.finalPriceUsd);
    return prices.length ? Math.min(...prices) : 0;
  }, [catalog]);

  // Предпроверка кошелька: балансы SOL/USDC + существует ли USDC-аккаунт.
  // owner передаётся явно на пути connect-on-buy: адрес там известен раньше,
  // чем состояние контекста успеет обновиться.
  const refreshFunds = useCallback(async ({ owner } = {}) => {
    const address = owner || wallet.walletAddress;
    if (!address || !catalog?.usdcMint) { setFunds(null); return null; }
    setFundsChecking(true);
    try {
      const f = await fetchWalletFunds({
        owner: address,
        usdcMint: catalog.usdcMint,
        rpcUrl: rpcProxyUrl(),
      });
      setFunds(f);
      return f;
    } finally {
      setFundsChecking(false);
    }
  }, [wallet.walletAddress, catalog?.usdcMint]);

  useEffect(() => {
    if (!catalog?.paymentsReady || !hasCryptoProducts) return;
    refreshFunds().catch(() => setFunds({ ok: false, reason: 'rpc_unavailable' }));
  }, [catalog?.paymentsReady, hasCryptoProducts, refreshFunds]);

  const paymentOptionsFor = useCallback((priceUsd) => evaluatePaymentOptions({
    funds,
    usdcNeeded: usdcNeededRaw(priceUsd),
    solNeeded: solNeededLamports(priceUsd, solUsdPrice),
    currencies: shopCurrencies,
  }), [funds, solUsdPrice, shopCurrencies]);

  // Умный дефолт: хватает USDC → USDC; иначе хватает SOL → SOL; не хватает
  // нигде → оставляем как есть (обе кнопки активны, текст объясняет нехватку).
  // Явный выбор игрока (currencyPinned) не перебиваем.
  const defaultOptions = useMemo(
    () => paymentOptionsFor(cheapestCryptoUsd),
    [paymentOptionsFor, cheapestCryptoUsd],
  );
  // Валюта: запомненный выбор игрока как стартовое значение, дальше умный
  // дефолт по балансам — но только пока игрок не выбрал сам (см. хук).
  const {
    currency,
    choose: chooseCurrency,
    syncAvailable: syncCurrencies,
  } = usePaymentCurrency({ options: defaultOptions, currencies: shopCurrencies });

  // ЛЮБАЯ смена валюты убирает прошлую ошибку и подсказку «оплатить в SOL» — и
  // ручная, и автоматическая от умного дефолта. До этого чистка висела на
  // обработчике кнопки, поэтому игрок, которого система сама увела на SOL после
  // отказа по балансу, продолжал видеть «не хватает USDC».
  useEffect(() => {
    setError('');
    setPayAlternative(null);
  }, [currency]);

  const loadCatalog = useCallback(async () => {
    try {
      if (inTelegram) {
        // /catalog/stars — отдельная витрина: включает starsOnly, не отдаёт
        // поля крипто-контура (paymentsReady/currencies/usdcMint и т.п.).
        const data = await api('/api/real-shop/catalog/stars');
        setCatalog({ enabled: true, paymentsReady: true, ...data });
      } else {
        const data = await api('/api/real-shop/catalog');
        setCatalog(data);
        if (data.solUsdPrice) setSolUsdPrice(data.solUsdPrice);
        syncCurrencies(data.currencies);
      }
    } catch (e) {
      setCatalog({ enabled: false, products: [], loadError: normalizeAppError(e) });
    } finally {
      setLoading(false);
    }
  }, [syncCurrencies, inTelegram]);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);

  // Build the success modal from a persisted/returned notice (product resolved
  // from the catalog; falls back to the notice's own fields).
  const surfaceNotice = useCallback((notice) => {
    if (!notice) return;
    const product = (catalog?.products || []).find((p) => p.productId === notice.productId)
      || { productId: notice.productId, name: notice.productName, reward: notice.grantedItems, category: notice.productType };
    setPurchaseSuccess((cur) => cur || {
      product,
      granted: notice.grantedItems,
      currency: notice.currency,
      paidAmount: notice.paidAmount,
      notice,
    });
  }, [catalog]);

  // Mark the shown notification as seen so it appears exactly once.
  const closePurchaseSuccess = useCallback(() => {
    const orderId = purchaseSuccess?.notice?.orderId;
    setPurchaseSuccess(null);
    if (orderId) { api('/api/real-shop/notice-seen', { userId, orderId }).catch(() => {}); }
  }, [purchaseSuccess, userId]);

  // Self-heal + persisted notifications: on shop open, reconcile any paid-but-
  // unfulfilled orders (no re-charge) and surface any unseen success notice —
  // so a purchase made before a reload / re-login is still shown and its reward
  // is present. Runs once per mount.
  const noticeCheckedRef = useRef(false);
  useEffect(() => {
    if (!catalog?.paymentsReady || !userId || noticeCheckedRef.current) return;
    noticeCheckedRef.current = true;
    let alive = true;
    (async () => {
      let notices = [];
      try {
        const r = await api('/api/real-shop/reconcile', { userId });
        if (alive && r?.count > 0 && r.user && onUserUpdate) onUserUpdate(r.user);
        if (Array.isArray(r?.notices)) notices = r.notices;
        // Non-blocking status only — the game stays fully usable while a purchase
        // is being looked up. Never surface raw RPC errors to the player.
        if (alive && !r?.count && (r?.recoveryPending || r?.needsReview) && r?.statusMessage) {
          setStatus(r.statusMessage);
        }
      } catch { /* best-effort */ }
      if (!notices.length) {
        try {
          const p = await api(`/api/real-shop/purchases/${encodeURIComponent(userId)}`);
          if (Array.isArray(p?.pendingNotices)) notices = p.pendingNotices;
        } catch { /* best-effort */ }
      }
      if (alive && notices.length) surfaceNotice(notices[0]);
    })();
    return () => { alive = false; };
  }, [catalog?.paymentsReady, userId, onUserUpdate, surfaceNotice]);

  async function handleBuyCrypto(product) {
    if (!catalog?.paymentsReady) return;
    // Level gate — never open a wallet or create an order below the threshold.
    if (purchaseLocked) {
      setError(lockMessage);
      return;
    }
    const isDryRun = !!catalog?.dryRun;
    // Connect-on-buy: if no wallet is connected, start the connection here.
    // On a mobile browser without an injected wallet, open the game inside the
    // wallet app (deeplink) instead of failing.
    let confirmedAddr = wallet.walletAddress || null;
    if (!isDryRun && !wallet.connected) {
      const strategy = mobilePaymentStrategy();
      if (strategy === 'open_in_browser') { openInExternalBrowser(window.location.href); return; }
      if (strategy === 'open_in_phantom') { openInPhantom(window.location.href); return; }
      // 'injected' (desktop / in-app browser): connect NOW so we can show and
      // verify the exact paying address before the transaction.
      try {
        const res = await wallet.handleConnect(wallet.providerId || 'phantom');
        confirmedAddr = res?.publicKey || confirmedAddr;
      } catch { return; }
    }
    // Address confirmation before paying — the player must acknowledge WHICH
    // wallet pays. Does not alter the payment chain: on cancel nothing happens.
    if (!isDryRun && confirmedAddr) {
      const provLabel = (wallet.providerId || 'wallet');
      const ok = window.confirm(
        t('shop.buyConfirm', {
          gameId: userId,
          product: product.name || product.productId,
          currency,
          provider: provLabel,
          address: wallet.shorten(confirmedAddr),
        }),
      );
      if (!ok) return;
    }
    setBuyingId(product.productId);
    setError('');
    setPayAlternative(null);
    setPurchaseSuccess(null);
    try {
      // Предпроверка ДО создания заказа: не заводим заказ, который этот кошелёк
      // не сможет оплатить (иначе в KV копились «pending» без шанса на оплату,
      // а игрок узнавал о проблеме только из симуляции).
      if (!isDryRun) {
        const freshFunds = await refreshFunds({ owner: confirmedAddr }).catch(() => null);
        const options = evaluatePaymentOptions({
          funds: freshFunds,
          usdcNeeded: usdcNeededRaw(product.finalPriceUsd),
          solNeeded: solNeededLamports(product.finalPriceUsd, solUsdPrice),
          currencies: shopCurrencies,
        });
        const chosen = currency === 'SOL' ? options.sol : options.usdc;
        if (options.known && chosen && !chosen.available) {
          const problem = payProblemText(t, {
            currency,
            options,
            usdcNeed: usdcNeededRaw(product.finalPriceUsd),
            solNeed: solNeededLamports(product.finalPriceUsd, solUsdPrice),
          });
          setError(problem.text);
          setPayAlternative(problem.alternative);
          return;
        }
      }

      const orderData = await api('/api/real-shop/orders', {
        userId,
        productId: product.productId,
        currency,
      });

      const { order, payment } = orderData;
      // Actual charge in the paid currency, computed server-side from priceUsd.
      const paidAmount = order.amount;
      let signature = null;
      let fromAddress = wallet.walletAddress || null;

      if (isDryRun || payment?.dryRun) {
        if (!wallet.connected) {
          await wallet.handleConnect(wallet.providerId || 'phantom');
          fromAddress = wallet.walletAddress;
        }
      } else {
        // Pay ONLY from the account the player confirmed. Compare the confirmed
        // address with the wallet's CURRENT active key and block on any mismatch
        // — never silently charge a different Phantom/Backpack/Solflare account.
        if (wallet.accountChanged) {
          setError(t('shop.walletAccountChanged'));
          return;
        }
        const activeKey = wallet.getActivePublicKey?.();
        if (wallet.walletAddress && activeKey && activeKey !== wallet.walletAddress) {
          setError(t('shop.walletAccountMismatch', { confirmed: wallet.shorten(wallet.walletAddress), active: wallet.shorten(activeKey) }));
          return;
        }
        const paid = await sendRealShopPayment(payment, {
          providerId: wallet.providerId,
          userId,
          orderId: order.orderId,
        });
        signature = paid.signature;
        fromAddress = paid.fromAddress;
        // Safety net: the address that actually paid must equal the confirmed one.
        if (wallet.walletAddress && fromAddress && fromAddress !== wallet.walletAddress) {
          setError(t('shop.walletPaidFromWrong', { from: wallet.shorten(fromAddress), expected: wallet.shorten(wallet.walletAddress) }));
          return;
        }
      }

      // Payment signed & sent — reward is NOT granted yet. Show a granting status
      // and only celebrate once the backend confirms fulfillment.
      setStatus(t('shop.paidConfirming'));

      const result = await api(`/api/real-shop/orders/${encodeURIComponent(order.orderId)}/confirm`, {
        userId,
        txSignature: signature,
        walletAddress: fromAddress,
        dryRun: isDryRun || payment?.dryRun,
      });

      setStatus('');
      // Fulfillment still pending (rare interruption) — it will self-heal; tell
      // the player it will be restored automatically instead of a false success.
      if (result.ok === false || result.stage === 'reconcile_pending') {
        setError(result.statusMessage || t('shop.paidPending'));
        return;
      }

      if (result.user && onUserUpdate) onUserUpdate(result.user);
      setPurchaseSuccess({
        product,
        granted: result.granted,
        currency,
        paidAmount,
        signature: result.txSignature || signature,
        dryRun: result.dryRun,
        notice: result.notice || null,
      });
      wallet.refreshConnected();
      refreshFunds().catch(() => {});
    } catch (e) {
      // Коды платёжных срывов (нет USDC-аккаунта / не хватает средств) → понятный
      // текст + рабочая альтернатива. Остальное — как раньше.
      const code = e?.code || e?.meta?.code || null;
      if (code && ['BUYER_USDC_ATA_MISSING', 'INSUFFICIENT_USDC', 'INSUFFICIENT_SOL'].includes(code)) {
        const problem = payProblemText(t, {
          currency,
          options: paymentOptionsFor(product.finalPriceUsd),
          usdcNeed: usdcNeededRaw(product.finalPriceUsd),
          solNeed: solNeededLamports(product.finalPriceUsd, solUsdPrice),
          serverError: e?.message,
          serverCode: code,
          serverAlternative: e?.alternative || e?.meta?.alternative || null,
        });
        setError(problem.text);
        setPayAlternative(problem.alternative);
        refreshFunds().catch(() => {});
      } else {
        setError(normalizeAppError(e));
      }
    } finally {
      setStatus('');
      setBuyingId(null);
    }
  }

  // Опрашивает reconcile по нарастающей паузе, пока баланс не изменится.
  // Прерывается сразу при первом успехе и при размонтировании компонента —
  // не бьёт API впустую по закрытому экрану.
  const pollReconcileForStars = useCallback(async () => {
    for (const delay of STARS_RECONCILE_DELAYS_MS) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (!mountedRef.current) return null;
      try {
        const r = await api('/api/real-shop/reconcile', { userId });
        if (r?.count > 0 && r.user) return r;
      } catch { /* очередная попытка перекроет сетевой сбой */ }
      if (!mountedRef.current) return null;
    }
    return null;
  }, [userId]);

  const grantFromReconciled = useCallback((product, reconciled) => {
    if (onUserUpdate) onUserUpdate(reconciled.user);
    const notice = Array.isArray(reconciled.notices) ? reconciled.notices[0] : null;
    setPurchaseSuccess({
      product,
      granted: notice?.grantedItems || product.reward,
      currency: 'XTR',
      paidAmount: product.starsPrice,
      notice: notice || null,
    });
  }, [onUserUpdate]);

  async function handleBuyStars(product) {
    if (purchaseLocked) {
      setError(lockMessage);
      return;
    }
    setBuyingId(product.productId);
    setError('');
    setStarsRetryProduct(null);
    setPurchaseSuccess(null);
    try {
      const created = await api('/api/real-shop/orders/stars', {
        userId,
        productId: product.productId,
      });

      const invoiceStatus = await openStarsInvoice(created.invoiceLink);
      // cancelled/failed — просто закрыть, без ошибки (игрок сам передумал/
      // Telegram отклонил инвойс).
      if (invoiceStatus !== 'paid') return;
      if (!mountedRef.current) return;

      // Не сбой, а процесс: вебхук может прийти позже, чем закрылся инвойс.
      setStarsWaiting(product);
      const reconciled = await pollReconcileForStars();
      if (!mountedRef.current) return;

      if (!reconciled) {
        setStarsRetryProduct(product);
        return;
      }
      grantFromReconciled(product, reconciled);
    } catch (e) {
      if (mountedRef.current) setError(normalizeAppError(e));
    } finally {
      if (mountedRef.current) {
        setBuyingId(null);
        setStarsWaiting(null);
      }
    }
  }

  // Ручная кнопка после истечения окна ожидания — игрок не должен догадываться
  // о переоткрытии магазина, чтобы увидеть начисление.
  async function handleStarsRecheck(product) {
    setStarsRetryProduct(null);
    setBuyingId(product.productId);
    setStarsWaiting(product);
    setError('');
    try {
      const r = await api('/api/real-shop/reconcile', { userId });
      if (!mountedRef.current) return;
      if (r?.count > 0 && r.user) {
        grantFromReconciled(product, r);
      } else {
        setStarsRetryProduct(product);
      }
    } catch (e) {
      if (mountedRef.current) setError(normalizeAppError(e));
    } finally {
      if (mountedRef.current) {
        setBuyingId(null);
        setStarsWaiting(null);
      }
    }
  }

  async function handleBuyCrystals(product) {
    setBuyingId(product.productId);
    setError('');
    setPurchaseSuccess(null);
    try {
      const result = await api('/api/real-shop/buy-crystals', {
        userId,
        productId: product.productId,
      });

      if (result.user && onUserUpdate) onUserUpdate(result.user);
      setPurchaseSuccess({
        product,
        granted: result.granted,
        currency: 'CRYSTALS',
        paidAmount: result.paidCrystals,
      });
    } catch (e) {
      setError(normalizeAppError(e));
    } finally {
      setBuyingId(null);
    }
  }

  if (loading) {
    return (
      <div className="real-shop real-shop--loading">
        <p className="real-shop__hint">{t('shop.loading')}</p>
      </div>
    );
  }

  return (
    <>
      {purchaseSuccess && (
        <RealShopPurchaseSuccess
          product={purchaseSuccess.product}
          granted={purchaseSuccess.granted}
          currency={purchaseSuccess.currency}
          paidAmount={purchaseSuccess.paidAmount}
          signature={purchaseSuccess.signature}
          notice={purchaseSuccess.notice}
          onNavigate={onNavigate}
          onClose={closePurchaseSuccess}
        />
      )}

      <section className="real-shop real-shop--bazaar" aria-labelledby="real-shop-title">
        <header className="real-shop__top">
          <div>
            <h2 id="real-shop-title" className="real-shop__title">{t('shop.title')}</h2>
            <p className="real-shop__lead">{inTelegram ? t('shop.leadTg') : t('shop.lead')}</p>
          </div>
        </header>

        {!catalog?.enabled && (
          <div className="real-shop__notice real-shop__notice--muted">
            {t('shop.comingSoon')}
          </div>
        )}

        {catalog?.enabled && hasCryptoProducts && catalog?.paymentsReady && (
          <div className="real-shop__notice real-shop__notice--ok">
            <span>
              {t('shop.payVia')}
              {solUsdPrice > 0 && (
                <span className="real-shop__rate">{t('shop.rate', { price: solUsdPrice.toFixed(2) })}</span>
              )}
            </span>
            {/* Балансы кошелька: без них непонятно, почему платёж не идёт. */}
            {/* Выбор валюты переехал отсюда на карточку товара, к цене. */}
            <span className="real-shop__balances">
              {fundsChecking && !funds ? t('shop.pay.checking') : null}
              {!fundsChecking && !wallet.connected ? t('shop.pay.connectForBalances') : null}
              {wallet.connected && funds?.ok === true ? t('shop.pay.balances', {
                sol: formatSol(funds.solLamports),
                usdc: formatUsdc(funds.usdcRaw),
              }) : null}
              {wallet.connected && funds && funds.ok === false ? t('shop.pay.balancesUnknown') : null}
            </span>
          </div>
        )}

        {catalog?.enabled && hasCryptoProducts && !catalog?.paymentsReady && (
          <div className="real-shop__notice real-shop__notice--warn">
            {t('shop.halted')}
          </div>
        )}

        {catalog?.enabled && hasCryptoProducts && catalog?.paymentsReady && purchaseLocked && (
          <div className="real-shop__notice real-shop__notice--warn">
            🔒 {lockMessage}
          </div>
        )}

        {status && <div className="real-shop__status real-shop__status--info">{status}</div>}
        {starsWaiting && (
          <div className="real-shop__status real-shop__status--info">
            <span className="real-shop__spinner" aria-hidden="true" />
            <span>{t('shop.starsConfirming')}</span>
          </div>
        )}
        {starsRetryProduct && (
          <div className="real-shop__status real-shop__status--warn">
            <span>{t('shop.starsPending')}</span>
            <button
              type="button"
              className="real-shop__alt-btn"
              onClick={() => handleStarsRecheck(starsRetryProduct)}
            >
              {t('shop.starsRecheck')}
            </button>
          </div>
        )}
        {error && (
          <div className="real-shop__status real-shop__status--err">
            <span>{error}</span>
            {/* Тупиковых сообщений быть не должно: если платить можно другой */}
            {/* валютой — сразу даём кнопку переключения. */}
            {payAlternative && shopCurrencies.includes(payAlternative) && (
              <button
                type="button"
                className="real-shop__alt-btn"
                onClick={() => chooseCurrency(payAlternative)}
              >
                {payAlternative === 'SOL' ? t('shop.pay.switchToSol') : t('shop.pay.switchToUsdc')}
              </button>
            )}
          </div>
        )}

        <div className="real-shop__list">
          {sections.length === 0 && (
            <p className="real-shop__hint real-shop__hint--empty">
              {catalog?.loadError
                ? t('shop.catalogError', { error: catalog.loadError })
                : t('shop.catalogEmpty')}
            </p>
          )}
          {sections.map((section) => (
            <div key={section.id} className="real-shop__section">
              {SECTION_BANNER[section.id] && shopBannerImage(SECTION_BANNER[section.id]) && (
                <img
                  className="real-shop__section-banner"
                  src={shopBannerImage(SECTION_BANNER[section.id])}
                  alt=""
                  loading="lazy"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              )}
              <h3 className="real-shop__section-title">{section.label}</h3>
              {section.isOrders ? (
                <MyOrdersPanel userId={userId} />
              ) : section.products.map((product) => {
                const isStars = inTelegram;
                const isCrypto = !isStars && product.paymentType === 'crypto';
                // Single source of truth is the USD price; SOL/USDC never change it.
                const finalPriceUsd = isCrypto ? product.finalPriceUsd : null;
                const priceUsd = isCrypto ? product.priceUsd : null;
                const purchased = product.oneTime && purchasedIds.includes(product.productId);
                const crystalDisabled = buyingId != null || purchased;
                const cryptoDisabled = !catalog?.paymentsReady || buyingId != null || !(finalPriceUsd > 0);
                const disabled = isCrypto ? cryptoDisabled : crystalDisabled;

                let onBuy = () => handleBuyCrystals(product);
                if (isStars) onBuy = () => handleBuyStars(product);
                else if (isCrypto) onBuy = () => handleBuyCrypto(product);

                return (
                  <RealShopRow
                    key={product.productId}
                    product={product}
                    paymentType={product.paymentType}
                    starsMode={isStars}
                    currency={currency}
                    currencies={isCrypto ? shopCurrencies : []}
                    onCurrencyChange={isCrypto ? chooseCurrency : undefined}
                    paymentOptions={isCrypto ? paymentOptionsFor(finalPriceUsd) : null}
                    finalPriceUsd={finalPriceUsd}
                    priceUsd={priceUsd}
                    discountPercent={product.discountPercent}
                    solUsdPrice={solUsdPrice}
                    locked={(isCrypto || isStars) && purchaseLocked}
                    lockedLabel={t('shop.lockedShort', { level: minLordLevel })}
                    crystalPrice={product.crystalPrice}
                    originalCrystalPrice={product.originalCrystalPrice}
                    userCrystals={userCrystals}
                    disabled={disabled}
                    busy={buyingId === product.productId}
                    walletConnected={wallet.connected}
                    purchased={purchased}
                    onBuy={onBuy}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
