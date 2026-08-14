import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api';
import { isTG } from '../platform';
import { assetUrl } from '../utils/imageAssets';
import { heroCodexPortraitSrc, HEROES_CATALOG } from '../data/heroesCatalog';
import { useMainnetWallet } from '../hooks/useMainnetWallet';
import { usePaymentCurrency } from '../hooks/usePaymentCurrency';
import { runRealShopPurchase } from '../utils/realShopPurchase';
import CurrencyChoice from '../components/CurrencyChoice';
import {
  fetchWalletFunds,
  evaluatePaymentOptions,
  usdcNeededRaw,
  solNeededLamports,
} from '../utils/walletFunds';
import { rpcProxyUrl } from '../utils/solanaPay';
import TabTitleRow from '../components/TabTitleRow';
import './LimitedOfferTab.css';

const HERO_NAME = Object.fromEntries(HEROES_CATALOG.map((h) => [h.templateId, h.name]));

const OFFER_ICON = '/images/ui/offer/limited-offer.svg';
const CONTEST_ICON = '/images/ui/offer/contest.svg';

function fmtLeft(ms, t) {
  if (!ms || ms <= 0) return t('offer.ended');
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  if (d > 0) return t('offer.leftDH', { d, h });
  const m = Math.floor((ms % 3600000) / 60000);
  return t('offer.leftHM', { h, m });
}

function prizeLabel(p, t) {
  const rank = p.rank ? `#${p.rank}` : `#${p.from}–${p.to}`;
  const parts = [];
  if (p.card === 'mythic') parts.push(t('offer.prize.mythicCard'));
  if (p.card === 'legendary') parts.push(t('offer.prize.legendaryCard'));
  if (p.crystals) parts.push(`💎 ${p.crystals.toLocaleString()}`);
  return { rank, text: parts.join(' + ') };
}

export default function LimitedOfferTab({ userId, onInvite, onUserUpdate }) {
  const { t } = useI18n();
  // Внутри Telegram крипто-покупки недоступны (там оплата Stars, а у лимит-
  // офферов starsPrice нет) — секции покупки скрываем, бесплатный реферальный
  // конкурс «Кровавый Призыв» остаётся. Гейт тот же isTG(), что в ShopTab.
  const inTelegram = useMemo(() => isTG(), []);
  const wallet = useMainnetWallet();
  const [data, setData] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [err, setErr] = useState('');
  const [buyErr, setBuyErr] = useState('');
  const [status, setStatus] = useState('');
  const [busyId, setBusyId] = useState(null);
  // Балансы кошелька для умного дефолта и подписи «не хватает»: null — ещё не
  // читали, { ok:false } — RPC недоступен (тогда ничего не запрещаем).
  const [funds, setFunds] = useState(null);

  const currencies = useMemo(
    () => (data?.currencies?.length ? data.currencies : ['USDC', 'SOL']),
    [data],
  );
  // Цена самого дешёвого товара вкладки — база для умного дефолта валюты.
  const cheapestUsd = useMemo(() => {
    const prices = [data?.offer?.priceUsd, data?.mythicOffer?.priceUsd]
      .map(Number).filter((n) => Number.isFinite(n) && n > 0);
    return prices.length ? Math.min(...prices) : 0;
  }, [data]);

  const paymentOptionsFor = useCallback((priceUsd) => evaluatePaymentOptions({
    funds,
    usdcNeeded: usdcNeededRaw(priceUsd),
    solNeeded: solNeededLamports(priceUsd, data?.solUsdPrice),
    currencies,
  }), [funds, data?.solUsdPrice, currencies]);

  const defaultOptions = useMemo(
    () => paymentOptionsFor(cheapestUsd),
    [paymentOptionsFor, cheapestUsd],
  );
  const {
    currency,
    choose: chooseCurrency,
    syncAvailable: syncCurrencies,
  } = usePaymentCurrency({ options: defaultOptions, currencies });

  // ЛЮБАЯ смена валюты убирает прошлую ошибку — и ручная, и автоматическая от
  // умного дефолта. Обёртки вокруг choose() тут мало: балансы приезжают уже
  // после отказа, система сама уводит игрока на SOL, а на экране продолжает
  // висеть «не хватает USDC» — сообщение про валюту, которой уже не платят.
  useEffect(() => { setBuyErr(''); }, [currency]);

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/limited-offer?userId=${encodeURIComponent(userId || '')}`);
      setData(d);
      // Валюта, выключенная флагами окружения, не должна остаться выбранной.
      syncCurrencies(d.currencies);
    } catch (e) { setErr(e?.message || t('offer.loadError')); }
  }, [userId, t, syncCurrencies]);

  useEffect(() => { load(); }, [load]);

  // Балансы читаем один раз на связку «кошелёк + mint»: они нужны и умному
  // дефолту валюты, и пометке «не хватает» на кнопке.
  useEffect(() => {
    const owner = wallet.walletAddress;
    if (!owner || !data?.usdcMint) return;
    let alive = true;
    fetchWalletFunds({ owner, usdcMint: data.usdcMint, rpcUrl: rpcProxyUrl() })
      .then((f) => { if (alive) setFunds(f); })
      .catch(() => { if (alive) setFunds({ ok: false, reason: 'rpc_unavailable' }); });
    return () => { alive = false; };
  }, [wallet.walletAddress, data?.usdcMint]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(id); }, []);

  const buy = useCallback(async (productId, name, priceUsd) => {
    setBuyErr('');
    await runRealShopPurchase({
      productId, productName: name, currency, userId, wallet,
      isDryRun: !!data?.dryRun, t,
      // Данные для предпроверки баланса ДО создания заказа (одиночные
      // RPC-вызовы внутри fetchWalletFunds — батчи наш тариф Helius отклоняет).
      priceUsd, solUsdPrice: data?.solUsdPrice, usdcMint: data?.usdcMint, currencies,
      cb: {
        onBusy: setBusyId,
        onError: setBuyErr,
        onStatus: setStatus,
        onUserUpdate,
        onSuccess: () => { setStatus(''); load(); },
      },
    });
  }, [userId, wallet, data, t, onUserUpdate, load, currency, currencies]);

  if (err) return <div className="tab-content"><p className="empty-text">{err}</p></div>;
  if (!data) return <div className="tab-content"><p className="empty-text">{t('common.loading')}</p></div>;

  const { offer, contest, mythicOffer } = data;

  return (
    <div className="tab-content limited-offer-tab">
      <TabTitleRow titleImg={OFFER_ICON} title={t('offer.title')} />

      {/* ── Недельный оффер легендарок: только за крипту — в TG скрыт ── */}
      {inTelegram && (
        <p className="lo-status">{t('offer.webOnly')}</p>
      )}
      {!inTelegram && (
      <div className="lo-section">
        <div className="lo-section__head">
          <span className="lo-section__badge lo-section__badge--hot">🔥 −{offer.discountPercent}%</span>
          <span className="lo-section__timer">⏳ {fmtLeft(offer.endAt - now, t)}</span>
        </div>
        <h3 className="lo-section__title">{t('offer.weeklyTitle')}</h3>
        <p className="lo-section__sub">{t('offer.weeklySub')}</p>
        {status && <p className="lo-status">{status}</p>}
        {buyErr && <p className="lo-status lo-status--err">{buyErr}</p>}

        <div className="lo-cards">
          {offer.heroes.map((h) => {
            const name = HERO_NAME[h.heroId] || h.heroId;
            return (
              <div key={h.productId} className={`lo-card${h.bought ? ' lo-card--bought' : ''}`}>
                <div className="lo-card__portrait">
                  <img src={heroCodexPortraitSrc(h.heroId)} alt={name} loading="lazy" />
                  <span className="lo-card__rarity">{t('market.rarity.legendary')}</span>
                </div>
                <div className="lo-card__name">{name}</div>
                <div className="lo-card__price">
                  <span className="lo-card__price-old">${offer.anchorUsd}</span>
                  <span className="lo-card__price-new">${offer.priceUsd}</span>
                </div>
                <button
                  type="button"
                  className="lo-card__buy"
                  disabled={h.bought || busyId === h.productId}
                  onClick={() => buy(h.productId, name, offer.priceUsd)}
                >
                  {h.bought ? t('offer.bought') : busyId === h.productId ? '…' : t('offer.buy')}
                </button>
                <CurrencyChoice
                  currency={currency}
                  currencies={currencies}
                  onCurrencyChange={chooseCurrency}
                  paymentOptions={paymentOptionsFor(offer.priceUsd)}
                  finalPriceUsd={offer.priceUsd}
                  solUsdPrice={data?.solUsdPrice}
                />
                <div className="lo-card__limit">{t('offer.limitOne')}</div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* ── Мифики дня (1.9.37): включается тумблером в админке. Тоже крипто —
           в TG скрыт вместе с недельным оффером ── */}
      {!inTelegram && mythicOffer && (
        <div className="lo-section lo-section--mythic">
          <div className="lo-section__head">
            <span className="lo-section__badge lo-section__badge--mythic">✦ −{mythicOffer.discountPercent}%</span>
            <span className="lo-section__timer">⏳ {fmtLeft(mythicOffer.endAt - now, t)}</span>
          </div>
          <h3 className="lo-section__title">{t('offer.mythicTitle')}</h3>
          <p className="lo-section__sub">{t('offer.mythicSub')}</p>

          <div className="lo-cards">
            {mythicOffer.heroes.map((h) => {
              const name = HERO_NAME[h.heroId] || h.heroId;
              const left = Math.max(0, mythicOffer.purchaseLimit - (h.bought || 0));
              return (
                <div key={h.productId} className={`lo-card lo-card--mythic${left === 0 ? ' lo-card--bought' : ''}`}>
                  <div className="lo-card__portrait">
                    <img src={heroCodexPortraitSrc(h.heroId)} alt={name} loading="lazy" />
                    <span className="lo-card__rarity lo-card__rarity--mythic">{t('market.rarity.mythic')}</span>
                  </div>
                  <div className="lo-card__name">{name}</div>
                  <div className="lo-card__price">
                    <span className="lo-card__price-old">${mythicOffer.anchorUsd}</span>
                    <span className="lo-card__price-new">${mythicOffer.priceUsd}</span>
                  </div>
                  <button
                    type="button"
                    className="lo-card__buy"
                    disabled={left === 0 || busyId === h.productId}
                    onClick={() => buy(h.productId, name, mythicOffer.priceUsd)}
                  >
                    {left === 0 ? t('offer.bought') : busyId === h.productId ? '…' : t('offer.buy')}
                  </button>
                  <CurrencyChoice
                    currency={currency}
                    currencies={currencies}
                    onCurrencyChange={chooseCurrency}
                    paymentOptions={paymentOptionsFor(mythicOffer.priceUsd)}
                    finalPriceUsd={mythicOffer.priceUsd}
                    solUsdPrice={data?.solUsdPrice}
                  />
                  <div className="lo-card__limit">
                    {t('offer.limitLeft', { left, limit: mythicOffer.purchaseLimit })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Конкурс «Кровавый Призыв» ── */}
      <div className="lo-section lo-section--contest">
        <div className="lo-section__head">
          <img className="lo-contest-icon" src={assetUrl(CONTEST_ICON)} alt="" />
          <span className="lo-section__timer">⏳ {fmtLeft(contest.endAt - now, t)}</span>
        </div>
        <h3 className="lo-section__title">{t('offer.contestTitle')}</h3>
        <p className="lo-section__sub">{t('offer.contestSub', { pct: data.commissionPct })}</p>

        <div className="lo-myrank">
          <span>{t('offer.myInvites')}</span>
          <b>{contest.myRefs}</b>
          <button type="button" className="lo-invite-btn" onClick={() => onInvite && onInvite()}>{t('offer.inviteCta')}</button>
        </div>
        {/* В конкурс идут только КВАЛИФИЦИРОВАННЫЕ рефералы — говорим об этом явно,
            иначе «пригласил, а счётчик 0» выглядит поломкой. */}
        <p className="lo-contest-req">
          ℹ️ {t('offer.contestReq', {
            level: contest.requirement?.lordLevel ?? 6,
            wins: contest.requirement?.wins ?? 5,
          })}
        </p>

        <div className="lo-prizes">
          {contest.prizes.map((p, i) => {
            const { rank, text } = prizeLabel(p, t);
            return (
              <div key={i} className={`lo-prize lo-prize--${p.rank || 'tier'}`}>
                <span className="lo-prize__rank">{rank}</span>
                <span className="lo-prize__reward">{text}</span>
              </div>
            );
          })}
        </div>

        <h4 className="lo-lb-title">{t('offer.leaderboard')}</h4>
        {contest.leaderboard.length === 0 ? (
          <p className="empty-text">{t('offer.lbEmpty')}</p>
        ) : (
          <ul className="lo-lb">
            {contest.leaderboard.map((r) => (
              <li key={r.userId} className={`lo-lb__row${r.userId === userId ? ' lo-lb__row--me' : ''}`}>
                <span className="lo-lb__rank">{r.rank}</span>
                <span className="lo-lb__nick">{r.nick || t('offer.anonLord')}</span>
                <span className="lo-lb__refs">{r.refs} 🤝</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
