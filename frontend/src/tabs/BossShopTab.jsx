import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../utils/api.js';
import { useI18n } from '../i18n';
import ResourceIcon from '../components/ResourceIcon';
import { materialAsset, assetUrl } from '../utils/imageAssets';
import './BossShopTab.css';

/**
 * Обменник осколков — лавка мирового босса (1.9.65).
 *
 * Витрина, цены и остатки недельных лимитов приходят С СЕРВЕРА
 * (backend/world-boss-shop.js). Здесь НЕТ ни одной копии цены, лимита или
 * порога: копии серверных формул на клиенте — главная причина того, что
 * интерфейс начинает врать после правки баланса.
 */

const SHARD_ICON = materialAsset('world_boss_shard');
const STAGE_BG = assetUrl('/images/backgrounds/chest-vault-bg.webp');

/** Порядок разделов витрины. Ковка первой — ради неё сюда и заходят. */
const GROUPS = [
  { id: 'forge', ids: ['temper_core', 'temper_core_pack', 'reforge_rune_pack'], accent: true },
  { id: 'summons', ids: ['summon_card', 'summon_card_bundle'] },
  { id: 'crystals', ids: ['crystals_small', 'crystals_big'] },
  { id: 'materials', ids: ['mat_common', 'mat_rare', 'mat_epic'] },
  { id: 'resources', ids: ['res_gold', 'res_wood', 'res_stone', 'res_iron'] },
];

/** Материал-представитель полосы редкости: отдельной картинки «редкие» нет. */
const RARITY_SAMPLE = { common: 'iron_ore', rare: 'silver_shard', epic: 'boss_heart' };

function LotIcon({ lot }) {
  if (lot.kind === 'resource') return <ResourceIcon type={lot.key} size="lg" />;
  const id = lot.kind === 'rarity' ? RARITY_SAMPLE[lot.key] : lot.key;
  return <img className="bshop-lot__img" src={materialAsset(id)} alt="" />;
}

function fmt(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1000) return `${Math.round(v / 1000)}K`;
  return String(v);
}

/** Сколько осталось до обнуления недельных лимитов. */
function useResetLeft(resetAt) {
  const [left, setLeft] = useState(() => Math.max(0, (resetAt || 0) - Date.now()));
  useEffect(() => {
    setLeft(Math.max(0, (resetAt || 0) - Date.now()));
    const id = setInterval(() => setLeft(Math.max(0, (resetAt || 0) - Date.now())), 60_000);
    return () => clearInterval(id);
  }, [resetAt]);
  return { d: Math.floor(left / 86_400_000), h: Math.floor((left % 86_400_000) / 3_600_000) };
}

export default function BossShopTab({ userId, onUserUpdate, onNavigate }) {
  const { t } = useI18n();
  const [shop, setShop] = useState(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(null);   // лот, который подтверждают
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api(`/api/world-boss/state/${userId}`);
      setShop(data?.shop || null);
    } catch (e) {
      setError(e?.message || String(e));
    }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const buy = async () => {
    if (!confirm) return;
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/world-boss/shop/buy', { userId, lotId: confirm.id, qty: 1 });
      if (res.shop) setShop(res.shop);
      if (res.user) onUserUpdate?.(res.user);
      setFlash(t(`bossShop.lot.${confirm.id}`, { n: fmt(confirm.amount) }));
      setTimeout(() => setFlash(''), 2600);
      setConfirm(null);
    } catch (e) {
      // Коды отказа приходят с сервера — переводим их здесь, а не показываем как есть.
      const code = e?.code || e?.error || '';
      setError(code === 'NOT_ENOUGH_SHARDS' ? t('bossShop.errNotEnough')
        : code === 'LIMIT_REACHED' ? t('bossShop.errLimit')
          : (e?.message || String(e)));
    } finally {
      setBusy(false);
    }
  };

  const { d, h } = useResetLeft(shop?.resetAt);
  const byId = Object.fromEntries((shop?.lots || []).map((l) => [l.id, l]));
  const shards = shop?.shards ?? 0;

  return (
    <div className="tab-content bshop" style={{ '--bshop-bg': `url(${STAGE_BG})` }}>
      <div className="bshop__art" aria-hidden />
      <h2 className="bshop__title">{t('bossShop.title')}</h2>

      <div className="bshop__balance">
        <img className="bshop__balance-icon" src={SHARD_ICON} alt="" />
        <b className="bshop__balance-value">{shards.toLocaleString()}</b>
        <span className="bshop__balance-name">{t('bossShop.shard')}</span>
        {shop?.resetAt > 0 && <span className="bshop__reset">{t('bossShop.reset', { d, h })}</span>}
      </div>

      {error && <p className="bshop__error">{error}</p>}
      {!shop && <p className="bshop__empty">{t('common.loading')}</p>}

      {shop && GROUPS.map((g) => {
        const lots = g.ids.map((id) => byId[id]).filter(Boolean);
        if (!lots.length) return null;
        return (
          <section key={g.id} className={`bshop__group${g.accent ? ' bshop__group--accent' : ''}`}>
            <h3 className="bshop__group-title">{t(`bossShop.group.${g.id}`)}</h3>
            {g.accent && <p className="bshop__group-sub">{t('bossShop.forgeNote')}</p>}
            <div className="bshop__grid">
              {lots.map((lot) => {
                const sold = lot.left <= 0;
                return (
                  <article key={lot.id} className={`bshop-lot${sold ? ' bshop-lot--sold' : ''}${g.accent ? ' bshop-lot--accent' : ''}`}>
                    <div className="bshop-lot__icon"><LotIcon lot={lot} /></div>
                    <p className="bshop-lot__name">{t(`bossShop.lot.${lot.id}`, { n: fmt(lot.amount) })}</p>
                    <p className="bshop-lot__left">
                      {sold ? t('bossShop.untilMonday') : t('bossShop.left', { left: lot.left, limit: lot.limit })}
                    </p>
                    <button
                      type="button"
                      className={`bshop-lot__buy${!lot.affordable ? ' bshop-lot__buy--off' : ''}`}
                      disabled={sold || !lot.affordable}
                      onClick={() => setConfirm(lot)}
                    >
                      {sold ? t('bossShop.soldOut') : (
                        <>
                          <img className="bshop-lot__cost-icon" src={SHARD_ICON} alt="" />
                          {lot.cost}
                        </>
                      )}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}

      <p className="bshop__hint">{t('bossShop.hint')}</p>
      {onNavigate && (
        <button type="button" className="bshop__to-boss" onClick={() => onNavigate('worldBoss')}>
          {t('bossShop.toBoss')}
        </button>
      )}

      {/*
        Окно подтверждения уходит ПОРТАЛОМ в document.body, а не рисуется тут же.
        Жалоба игрока: «подтверждение снизу, не могу его найти». Причина — у
        .tab-content стоит backdrop-filter (index.css), а он, как и transform,
        делает элемент точкой отсчёта для position:fixed внутри. Окно цеплялось
        не к экрану, а к длинной карточке магазина и уезжало на ~700px ниже
        видимой части — замерено и на телефоне, и на ПК. Портал в body убирает
        причину; так же сделано в SeasonPassModal.
      */}
      {confirm && createPortal(
        <div className="bshop-confirm" role="dialog" aria-modal="true" onClick={() => !busy && setConfirm(null)}>
          <div className="bshop-confirm__card" onClick={(e) => e.stopPropagation()}>
            <h4 className="bshop-confirm__title">{t('bossShop.confirmTitle')}</h4>
            <div className="bshop-confirm__icon"><LotIcon lot={confirm} /></div>
            <p className="bshop-confirm__goods">{t(`bossShop.lot.${confirm.id}`, { n: fmt(confirm.amount) })}</p>
            <div className="bshop-confirm__calc">
              <span>{t('bossShop.willSpend')}</span>
              <img className="bshop-confirm__shard" src={SHARD_ICON} alt="" />
              <b>{confirm.cost}</b>
            </div>
            <div className="bshop-confirm__calc bshop-confirm__calc--rest">
              <span>{t('bossShop.willRest')}</span>
              <img className="bshop-confirm__shard" src={SHARD_ICON} alt="" />
              <b>{Math.max(0, shards - confirm.cost).toLocaleString()}</b>
            </div>
            <div className="bshop-confirm__btns">
              <button type="button" className="bshop-confirm__btn" disabled={busy} onClick={() => setConfirm(null)}>
                {t('common.cancel')}
              </button>
              <button type="button" className="bshop-confirm__btn bshop-confirm__btn--primary" disabled={busy} onClick={buy}>
                {t('bossShop.doExchange')}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {flash && <div className="bshop__flash" role="status">{t('bossShop.got', { name: flash })}</div>}
    </div>
  );
}
