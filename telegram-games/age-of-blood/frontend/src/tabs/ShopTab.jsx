import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../utils/api.js';
import { SHOP_PACKAGES } from '../data/shopPackages';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { TAB_ICONS } from '../constants/tabIcons';
import TabTitleRow from '../components/TabTitleRow';


function WheelOfFortune({ userId, onUserUpdate }) {
  const [status, setStatus] = useState(null);
  const [spinning, setSpinning] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      const data = await api(`/api/wheel/status/${userId}`);
      setStatus(data);
    } catch (e) { setError(normalizeAppError(e)); }
  }, [userId]);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  async function handleSpin() {
    if (spinning || !status) return;
    setError('');
    setResult(null);
    setSpinning(true);

    const segCount = status.segments.length;
    let ticks = 0;
    const totalTicks = 24;
    const spinTimer = setInterval(() => {
      ticks++;
      setHighlight((h) => (h + 1) % segCount);
      if (ticks >= totalTicks) clearInterval(spinTimer);
    }, 90 + ticks * 4);

    try {
      const data = await api('/api/wheel/spin', { userId });
      setTimeout(() => {
        clearInterval(spinTimer);
        const idx = status.segments.findIndex((s) => s.id === data.segmentId);
        setHighlight(idx >= 0 ? idx : 0);
        setResult(data);
        setSpinning(false);
        onUserUpdate(data.user);
        loadStatus();
      }, 2300);
    } catch (e) {
      clearInterval(spinTimer);
      setSpinning(false);
      setError(normalizeAppError(e));
    }
  }

  if (!status) return null;

  return (
    <div className="wheel-wrap">
      <h3 className="section-title">🎰 Колесо Фортуны</h3>
      <div className="wheel-reel">
        {status.segments.map((seg, i) => (
          <div key={seg.id} className={`wheel-seg ${i === highlight ? 'wheel-seg-active' : ''}`}>
            {seg.label}
          </div>
        ))}
      </div>

      {error && <p className="sheet-error">{error}</p>}

      {result && !spinning && (
        <div className="wheel-result">
          🎉 Выпало: <b>{status.segments.find((s) => s.id === result.segmentId)?.label}</b>
          {result.wasFree && <span className="wheel-free-tag"> (бесплатный спин)</span>}
        </div>
      )}

      <button type="button" className="btn btn-red" disabled={spinning} onClick={handleSpin}>
        {spinning ? 'Крутим…' : status.freeReady
          ? '🎁 Бесплатный спин'
          : `💎 Спин за ${status.spinCostCrystals}`}
      </button>
      {!status.freeReady && (
        <p className="wheel-cooldown">Бесплатный спин через {Math.ceil(status.msLeft / 3600000)} ч</p>
      )}
    </div>
  );
}

export default function ShopTab({ userId, resources, onBuy, localBonus, onUserUpdate, vip }) {
  const [bought, setBought] = useState({});
  const [msg, setMsg] = useState('');
  const [deals, setDeals] = useState([]);

  useEffect(() => {
    api(`/api/shop/status/${userId}`).then((d) => setDeals(d.deals || [])).catch(() => setDeals([]));
  }, [userId]);

  const vipDiscount = vip?.shopDiscount || 0;

  const displayRes = {
    gold: (resources.gold || 0) + (localBonus.gold || 0),
    crystals: (resources.crystals || 0) + (localBonus.crystals || 0),
  };

  function priceWithDiscount(pkg) {
    if (!pkg.isCrystalPurchase || !pkg.price.gold) return pkg.price;
    return { ...pkg.price, gold: Math.round(pkg.price.gold * (1 - vipDiscount)) };
  }

  function canAfford(price) {
    return Object.entries(price).every(([k, v]) => (displayRes[k] || 0) >= v);
  }

  async function handleBuy(pkg, dealId = null) {
    const price = dealId
      ? (deals.find((d) => d.id === dealId)?.price || priceWithDiscount(pkg))
      : priceWithDiscount(pkg);
    if (!canAfford(price)) { setMsg('Недостаточно ресурсов!'); setTimeout(() => setMsg(''), 2000); return; }

    try {
      await onBuy(pkg, dealId);
      setBought((b) => ({ ...b, [pkg.id]: (b[pkg.id] || 0) + 1 }));
      setMsg(`✅ Куплено: ${pkg.name}`);
    } catch (e) {
      setMsg(e.message || 'Ошибка покупки');
    }
    setTimeout(() => setMsg(''), 2000);
  }

  return (
    <div className="tab-content">
      <TabTitleRow titleImg={TAB_ICONS.shop} title="Магазин" helpId="tabs.shop" />
      <div className="shop-balance">
        <span>🪙 {fmt(displayRes.gold)}</span>
        <span>💎 {fmt(displayRes.crystals)}</span>
      </div>
      {msg && <p className="forge-msg">{msg}</p>}
      {vipDiscount > 0 && (
        <div className="forge-discount-banner" style={{ marginBottom: 10 }}>
          👑 VIP {vip.level}: скидка на алмазы −{Math.round(vipDiscount * 100)}%
        </div>
      )}

      <WheelOfFortune userId={userId} onUserUpdate={onUserUpdate} />

      {deals.length > 0 && (
        <>
          <h3 className="section-title" style={{ marginTop: 18 }}>🔥 Сделки дня</h3>
          <div className="shop-grid">
            {deals.map((deal) => {
              const pkg = SHOP_PACKAGES.find((p) => p.id === deal.packId);
              if (!pkg) return null;
              const price = deal.price || pkg.price;
              const affordable = canAfford(price);
              const priceKey = Object.keys(price)[0];
              const priceVal = Object.values(price)[0];
              const priceIcon = { gold: '🪙', crystals: '💎' }[priceKey];
              return (
                <div key={deal.id} className={`shop-card shop-card--deal ${!affordable ? 'shop-card-locked' : ''}`}>
                  <span className="shop-card-icon">{deal.icon || pkg.icon}</span>
                  <p className="shop-card-name">{deal.name || pkg.name}</p>
                  <p className="shop-card-desc">−{Math.round((deal.discount || 0) * 100)}% · {deal.desc || pkg.desc}</p>
                  <button
                    type="button"
                    className={`shop-buy-btn ${affordable ? 'shop-buy-active' : ''}`}
                    onClick={() => handleBuy(pkg, deal.id)}
                    disabled={!affordable}
                  >
                    {priceIcon} {fmt(priceVal)}
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}

      <h3 className="section-title" style={{ marginTop: 18 }}>🛒 Наборы</h3>
      <div className="shop-grid">
        {SHOP_PACKAGES.map((pkg) => {
          const price = priceWithDiscount(pkg);
          const affordable = canAfford(price);
          const priceKey = Object.keys(price)[0];
          const priceVal = Object.values(price)[0];
          const priceIcon = { gold: '🪙', crystals: '💎' }[priceKey];
          return (
            <div key={pkg.id} className={`shop-card ${!affordable ? 'shop-card-locked' : ''}`}>
              <span className="shop-card-icon">{pkg.icon}</span>
              <p className="shop-card-name">{pkg.name}</p>
              <p className="shop-card-desc">{pkg.desc}</p>
              <button
                type="button"
                className={`shop-buy-btn ${affordable ? 'shop-buy-active' : ''}`}
                onClick={() => handleBuy(pkg)}
                disabled={!affordable}
              >
                {priceIcon} {fmt(priceVal)}
                {pkg.isCrystalPurchase && vipDiscount > 0 && (
                  <s className="cu-cost-orig"> {fmt(pkg.price.gold)}</s>
                )}
              </button>
              {bought[pkg.id] > 0 && <span className="shop-bought-badge">{bought[pkg.id]}×</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
