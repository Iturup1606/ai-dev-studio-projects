import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../utils/api';
import { normalizeAppError } from '../utils/gameFormat';
import { useMainnetWallet } from '../hooks/useMainnetWallet';
import { sendRealShopPayment } from '../utils/solanaPay';
import { isTelegramWebView, openInExternalBrowser, openInPhantom, mobilePaymentStrategy } from '../utils/solanaWallet';
import { shopBannerImage } from '../utils/imageAssets';

/** Category → promo banner key (only categories that ship a banner). */
const SECTION_BANNER = {
  starter: 'starter',
  season_pass: 'seasonPass',
  battle_pass: 'battlePass',
  founder: 'founder',
};
import RealShopPurchaseSuccess from './RealShopPurchaseSuccess';
import RealShopRow from './RealShopRow';
import './RealShopPanel.css';

const SECTION_ORDER = ['starter', 'diamonds', 'season_pass', 'chests', 'resources', 'vip', 'battle_pass', 'cosmetics', 'founder'];

const SECTION_LABELS = {
  starter: 'Стартовые наборы · за деньги',
  diamonds: 'Алмазы · за USDC/SOL',
  season_pass: 'Сезонные пропуски · $10 / $30',
  chests: 'Сундуки · за алмазы',
  resources: 'Ресурсы · за алмазы',
  vip: 'VIP · за алмазы',
  battle_pass: 'Боевой пропуск · за алмазы',
  cosmetics: 'Косметика · за алмазы',
  founder: 'Founder Pack · за алмазы',
};

export default function RealShopPanel({ userId, onUserUpdate, purchasedIds = [], userCrystals = 0 }) {
  const wallet = useMainnetWallet();
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState('USDC');
  const [buyingId, setBuyingId] = useState(null);
  const [purchaseSuccess, setPurchaseSuccess] = useState(null);
  const [error, setError] = useState('');

  const loadCatalog = useCallback(async () => {
    try {
      const data = await api('/api/real-shop/catalog');
      setCatalog(data);
      if (data.currencies?.length && !data.currencies.includes(currency)) {
        setCurrency(data.currencies[0]);
      }
    } catch (e) {
      setCatalog({ enabled: false, products: [], loadError: normalizeAppError(e) });
    } finally {
      setLoading(false);
    }
  }, [currency]);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);

  const sections = useMemo(() => {
    const products = catalog?.products || [];
    const byCat = {};
    products.forEach((p) => {
      if (!byCat[p.category]) byCat[p.category] = [];
      byCat[p.category].push(p);
    });
    return SECTION_ORDER
      .filter((id) => byCat[id]?.length)
      .map((id) => ({
        id,
        label: SECTION_LABELS[id] || id,
        products: byCat[id],
        paymentType: byCat[id][0]?.paymentType || 'crystals',
      }));
  }, [catalog]);

  const hasCryptoProducts = useMemo(
    () => (catalog?.products || []).some((p) => p.paymentType === 'crypto'),
    [catalog],
  );

  async function handleBuyCrypto(product) {
    if (!catalog?.paymentsReady) return;
    setBuyingId(product.productId);
    setError('');
    setPurchaseSuccess(null);
    const paidAmount = product.prices?.[currency];
    const isDryRun = !!catalog?.dryRun;
    try {
      const orderData = await api('/api/real-shop/orders', {
        userId,
        productId: product.productId,
        currency,
      });

      const { order, payment } = orderData;
      let signature = null;
      let fromAddress = wallet.walletAddress || null;

      if (isDryRun || payment?.dryRun) {
        if (!wallet.connected) {
          await wallet.handleConnect(wallet.providerId || 'phantom');
          fromAddress = wallet.walletAddress;
        }
      } else {
        const paid = await sendRealShopPayment(payment, {
          providerId: wallet.providerId,
          userId,
          orderId: order.orderId,
        });
        signature = paid.signature;
        fromAddress = paid.fromAddress;
      }

      const result = await api(`/api/real-shop/orders/${encodeURIComponent(order.orderId)}/confirm`, {
        userId,
        txSignature: signature,
        walletAddress: fromAddress,
        dryRun: isDryRun || payment?.dryRun,
      });

      if (result.user && onUserUpdate) onUserUpdate(result.user);
      setPurchaseSuccess({
        product,
        granted: result.granted,
        currency,
        paidAmount,
        signature: result.txSignature || signature,
        dryRun: result.dryRun,
      });
      wallet.refreshConnected();
    } catch (e) {
      setError(normalizeAppError(e));
    } finally {
      setBuyingId(null);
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
        <p className="real-shop__hint">Загрузка магазина…</p>
      </div>
    );
  }

  const network = catalog?.network || 'mainnet-beta';

  return (
    <>
      {purchaseSuccess && (
        <RealShopPurchaseSuccess
          product={purchaseSuccess.product}
          granted={purchaseSuccess.granted}
          currency={purchaseSuccess.currency}
          paidAmount={purchaseSuccess.paidAmount}
          signature={purchaseSuccess.signature}
          onClose={() => setPurchaseSuccess(null)}
        />
      )}

      <section className="real-shop real-shop--bazaar" aria-labelledby="real-shop-title">
        <header className="real-shop__top">
          <div>
            <h2 id="real-shop-title" className="real-shop__title">Лавка Лорда</h2>
            <p className="real-shop__lead">Стартовые наборы и алмазы — USDC/SOL · остальное — алмазы в игре</p>
          </div>
          <span className="real-shop__badge">{network === 'mainnet-beta' ? 'Mainnet' : network}</span>
        </header>

        {!catalog?.enabled && (
          <div className="real-shop__notice real-shop__notice--muted">
            Магазин за криптовалюту скоро откроется. Алмазы доступны в игре.
            {import.meta.env.DEV && <span className="real-shop__dev-hint"> (dev: REAL_SHOP_ENABLED=1)</span>}
          </div>
        )}

        {catalog?.enabled && hasCryptoProducts && catalog?.paymentsReady && (
          <div className={`real-shop__notice ${catalog?.dryRun ? 'real-shop__notice--dryrun' : 'real-shop__notice--ok'}`}>
            {catalog?.dryRun ? (
              <>
                <strong>DRY RUN</strong> — реальные списания отключены. Тестовая выдача без on-chain оплаты.
              </>
            ) : (
              <>Оплата USDC/SOL на Mainnet</>
            )}
            {catalog?.treasuryAddressShort && (
              <span className="real-shop__treasury">
                Treasury: <code>{catalog.treasuryAddressShort}</code>
              </span>
            )}
          </div>
        )}

        {catalog?.enabled && hasCryptoProducts && !catalog?.paymentsReady && (
          <div className="real-shop__notice real-shop__notice--warn">
            Покупки за криптовалюту временно недоступны — попробуйте позже.
            {import.meta.env.DEV && <span className="real-shop__dev-hint"> (dev: REAL_SHOP_TREASURY_ADDRESS)</span>}
          </div>
        )}

        {hasCryptoProducts && (
          <div className="real-shop__toolbar">
            {!wallet.connected ? (
              <div className="real-shop__wallet-inline">
                {wallet.providers.length === 0 ? (
                  <>
                    {mobilePaymentStrategy() === 'open_in_browser' ? (
                      <>
                        <span className="real-shop__hint">Telegram блокирует кошелёк — откройте во внешнем браузере</span>
                        <button type="button" className="real-shop__link-btn" onClick={() => openInExternalBrowser(window.location.href)}>
                          Открыть в браузере
                        </button>
                      </>
                    ) : mobilePaymentStrategy() === 'open_in_phantom' ? (
                      <>
                        <span className="real-shop__hint">Оплата USDC/SOL через Phantom Mobile</span>
                        <button type="button" className="real-shop__wallet-btn" onClick={() => openInPhantom(window.location.href)}>
                          Открыть в Phantom
                        </button>
                      </>
                    ) : (
                      <span className="real-shop__hint">Установите Phantom для покупок за USDC/SOL</span>
                    )}
                  </>
                ) : (
                  wallet.walletProviders.filter((p) => wallet.providers.some((x) => x.id === p.id)).map((p) => (
                    <button key={p.id} type="button" className="real-shop__wallet-btn" disabled={wallet.busy} onClick={() => wallet.handleConnect(p.id)}>
                      {p.label}
                    </button>
                  ))
                )}
              </div>
            ) : (
              <div className="real-shop__wallet-inline real-shop__wallet-inline--ok">
                <span>{wallet.shorten(wallet.walletAddress)}</span>
                <button type="button" className="real-shop__link-btn" onClick={wallet.handleDisconnect}>Отключить</button>
              </div>
            )}

            {(catalog?.currencies?.length > 1) && (
              <div className="real-shop__currency">
                {catalog.currencies.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`real-shop__currency-btn ${currency === c ? 'real-shop__currency-btn--active' : ''}`}
                    onClick={() => setCurrency(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {error && <div className="real-shop__status real-shop__status--err">{error}</div>}

        <div className="real-shop__list">
          {sections.length === 0 && (
            <p className="real-shop__hint real-shop__hint--empty">
              {catalog?.loadError
                ? `Не удалось загрузить каталог: ${catalog.loadError}`
                : 'Каталог пуст. Перезапустите backend и обновите страницу (Ctrl+F5).'}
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
              {section.products.map((product) => {
                const isCrypto = product.paymentType === 'crypto';
                const price = isCrypto ? product.prices?.[currency] : null;
                const original = isCrypto ? product.originalPrice?.[currency] : null;
                const purchased = product.oneTime && purchasedIds.includes(product.productId);
                const crystalDisabled = buyingId != null || purchased;
                const cryptoDisabled = !catalog?.paymentsReady || !wallet.connected || buyingId != null || price == null;

                return (
                  <RealShopRow
                    key={product.productId}
                    product={product}
                    paymentType={product.paymentType}
                    currency={currency}
                    price={price}
                    originalPrice={original}
                    crystalPrice={product.crystalPrice}
                    originalCrystalPrice={product.originalCrystalPrice}
                    userCrystals={userCrystals}
                    disabled={isCrypto ? cryptoDisabled : crystalDisabled}
                    busy={buyingId === product.productId}
                    walletConnected={wallet.connected}
                    purchased={purchased}
                    onBuy={() => (isCrypto ? handleBuyCrypto(product) : handleBuyCrystals(product))}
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
