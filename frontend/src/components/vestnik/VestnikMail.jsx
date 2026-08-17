import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { api } from '../../utils/api.js';
import { fmt, resourceIconPath, RES_META } from '../../app/gameUiShared';
import { CRAFT_MATERIALS } from '../../utils/backpackItems';
import { materialAsset } from '../../utils/imageAssets';
import { FILTER_ICON, UI_ICON } from './vestnikAssets';

const FILTERS = ['all', 'rewards', 'system', 'read'];

/** «6 д. 23 ч.» — сколько письмо ещё пролежит в ящике. */
function timeLeft(expiresAt, now, t) {
  const ms = Math.max(0, (expiresAt || 0) - now);
  const days = Math.floor(ms / 86400000);
  const hours = Math.floor((ms % 86400000) / 3600000);
  if (days > 0) return t('vestnik.mail.leftDh', { d: days, h: hours });
  const minutes = Math.floor((ms % 3600000) / 60000);
  return hours > 0 ? t('vestnik.mail.leftHm', { h: hours, m: minutes }) : t('vestnik.mail.leftM', { m: minutes });
}

function RewardChip({ resKey, amount }) {
  const { t } = useI18n();
  const src = resourceIconPath(resKey);
  const meta = RES_META[resKey];
  // Название вложения рядом с числом (2.0.21, заказ владельца «надо, чтоб было
  // название, чего мы отправляем»). До этого письмо показывало иконку и цифру:
  // «10 000» — а чего именно, игрок угадывал по картинке. Подписи в title мало,
  // на телефоне её не открыть.
  const name = meta?.labelKey ? t(meta.labelKey) : (meta?.label || resKey);
  return (
    <span className="vs-loot" title={name}>
      {src
        ? <img src={src} alt="" aria-hidden loading="lazy" />
        : <span className="vs-loot__emoji">{meta?.emoji || '🎁'}</span>}
      <span className="vs-loot__name">{name}</span>
      <b>{fmt(amount)}</b>
    </span>
  );
}

/**
 * Материал во вложении письма (2.0.21).
 *
 * Материалы приходят письмом с той же кнопкой «Забрать», что и ресурсы, — до
 * этого админская выдача ядер заточки и камней падала в рюкзак молча, и игрок
 * не знал, что ему что-то выдали. Название берём из каталога рюкзака, чтобы в
 * письме и в рюкзаке вещь называлась одинаково.
 */
function MaterialChip({ matKey, amount }) {
  const { t } = useI18n();
  const meta = CRAFT_MATERIALS[matKey];
  const name = meta?.nameKey ? t(meta.nameKey) : (meta?.name || matKey);
  // Картинка — та же, что в рюкзаке и кузнице (2.0.21, замечание владельца
  // «иконки другие»). Эмодзи остаётся запасным вариантом: у материала может не
  // оказаться файла, и тогда лучше значок, чем пустое место.
  const [broken, setBroken] = useState(false);
  return (
    <span className="vs-loot vs-loot--material" title={name}>
      {broken
        ? <span className="vs-loot__emoji">{meta?.icon || '🧩'}</span>
        : (
          <img
            src={materialAsset(matKey)}
            alt=""
            aria-hidden
            loading="lazy"
            onError={() => setBroken(true)}
          />
        )}
      {/* Название прямо во вложении: «7 чего именно» — первое, что игрок хочет
          знать, а тултип на телефоне не открыть. */}
      <span className="vs-loot__name">{name}</span>
      <b>{fmt(amount)}</b>
    </span>
  );
}

/**
 * Почта «Вестника»: фильтры, вложения прямо в списке и «Забрать всё».
 *
 * Наградные письма отделены от новостных фильтром, а не сортировкой: игрок
 * заходит сюда за наградой, и искать её среди системных писем не должен.
 */
export default function VestnikMail({ userId, onUserUpdate, onSummary }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [opened, setOpened] = useState(null);
  const [flash, setFlash] = useState('');
  const now = Date.now();

  const sync = useCallback((data) => {
    setMessages(data.messages || []);
    if (data.summary) onSummary?.(data.summary);
    if (data.user) onUserUpdate?.(data.user);
  }, [onSummary, onUserUpdate]);

  useEffect(() => {
    let active = true;
    api(`/api/mail/${userId}`)
      .then((d) => { if (active) sync(d); })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, sync]);

  const claimable = useMemo(
    () => messages.filter((m) => m.hasReward && !m.claimedAt),
    [messages],
  );

  const shown = useMemo(() => messages.filter((m) => {
    if (filter === 'rewards') return m.hasReward;
    if (filter === 'system') return !m.hasReward;
    if (filter === 'read') return !!m.readAt;
    return true;
  }), [messages, filter]);

  async function markRead(mail) {
    if (mail.readAt) return;
    try { sync(await api('/api/mail/read', { userId, mailId: mail.id })); }
    catch (e) { setError(e.message); }
  }

  async function claim(mail) {
    if (busyId) return;
    setBusyId(mail.id); setError('');
    try { sync(await api('/api/mail/claim', { userId, mailId: mail.id })); }
    catch (e) { setError(e.message); }
    finally { setBusyId(null); }
  }

  // Один запрос на все письма: серия claim'ов с клиента теряла часть наград на
  // конфликтах сохранения профиля (см. /api/mail/claim-all на сервере).
  async function claimAll() {
    if (busyId || !claimable.length) return;
    setBusyId('all'); setError('');
    try {
      const data = await api('/api/mail/claim-all', { userId });
      sync(data);
      // Материалы считаем наравне с ресурсами: письмо может состоять из одних
      // ядер заточки, и «забирать нечего» на полученную выдачу — прямая ложь.
      const got = [
        ...Object.entries(data.rewards || {}),
        ...Object.entries(data.materials || {}),
      ].filter(([, v]) => v > 0);
      setFlash(got.length ? t('vestnik.mail.claimedAll', { n: data.claimed }) : t('vestnik.mail.nothingToClaim'));
      // Частичный успех — честно говорим, что часть писем не отдалась.
      if (data.failed?.length) setError(t('vestnik.mail.partial', { n: data.failed.length }));
      setTimeout(() => setFlash(''), 2500);
    } catch (e) { setError(e.message); }
    finally { setBusyId(null); }
  }

  function open(mail) {
    setOpened(mail.id);
    markRead(mail);
  }

  const rewardsOf = (m) => Object.entries(m.rewards || {}).filter(([, v]) => Number(v) > 0);
  const materialsOf = (m) => Object.entries(m.materials || {}).filter(([, v]) => Number(v) > 0);
  const detail = messages.find((m) => m.id === opened) || null;

  return (
    <div className="vs-mail">
      <div className="vs-filters" role="tablist" aria-label={t('vestnik.mail.filters')}>
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            className={`vs-filter ${filter === f ? 'is-active' : ''}`}
            onClick={() => setFilter(f)}
          >
            <img src={FILTER_ICON[f]} alt="" aria-hidden />
            <span>{t(`vestnik.mail.filter.${f}`)}</span>
          </button>
        ))}
      </div>

      <div className="vs-mail__bar">
        {flash && <span className="vs-flash">{flash}</span>}
        <button
          type="button"
          className="vs-claim-all"
          disabled={!claimable.length || busyId === 'all'}
          onClick={claimAll}
        >
          <img src={UI_ICON.claimAll} alt="" aria-hidden />
          {t('vestnik.mail.claimAll')}
          {claimable.length > 0 && <span className="vs-claim-all__count">{claimable.length}</span>}
        </button>
      </div>

      {error && <p className="vs-error">{error}</p>}

      <div className="vs-scroll">
        {loading && <p className="vs-empty">{t('mail.loading')}</p>}
        {!loading && !shown.length && <p className="vs-empty">{t('mail.empty')}</p>}

        {shown.map((m) => {
          const claimed = !!m.claimedAt;
          return (
            <div
              key={m.id}
              className={`vs-letter vs-letter--${m.type || 'system'} ${m.readAt ? '' : 'is-unread'} ${claimed ? 'is-claimed' : ''}`}
            >
              <button type="button" className="vs-letter__open" onClick={() => open(m)} aria-label={m.title}>
                <img className="vs-letter__seal" src={FILTER_ICON[m.hasReward ? 'rewards' : 'system']} alt="" aria-hidden loading="lazy" />
                <span className="vs-letter__left">
                  <span className="vs-letter__title">{m.title}</span>
                  <span className="vs-letter__body">{m.body}</span>
                  {m.hasReward && (
                    <span className="vs-letter__loot">
                      {rewardsOf(m).map(([key, amount]) => <RewardChip key={key} resKey={key} amount={amount} />)}
                      {materialsOf(m).map(([key, amount]) => <MaterialChip key={key} matKey={key} amount={amount} />)}
                    </span>
                  )}
                  <span className="vs-letter__time">
                    {claimed
                      ? `✓ ${t('common.claimed')}`
                      : `⏳ ${timeLeft(m.expiresAt, now, t)}`}
                  </span>
                </span>
              </button>
              {m.hasReward && !claimed && (
                <button
                  type="button"
                  className="vs-letter__claim"
                  disabled={busyId === m.id || busyId === 'all'}
                  onClick={() => claim(m)}
                >
                  {busyId === m.id ? t('mail.claiming') : t('common.claim')}
                </button>
              )}
              {!m.readAt && <span className="vs-letter__dot" aria-label={t('mail.unread')} />}
              {claimed && <span className="vs-letter__stamp">{t('common.claimed')}</span>}
            </div>
          );
        })}
      </div>

      {detail && (
        <div className="vs-detail-overlay" onClick={() => setOpened(null)}>
          <div className="vs-detail" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="vs-detail__close" onClick={() => setOpened(null)} aria-label={t('common.close')}>✕</button>
            <h3 className="vs-detail__title">{detail.title}</h3>
            <p className="vs-detail__meta">
              {new Date(detail.createdAt).toLocaleDateString()} · {t('mail.until')} {new Date(detail.expiresAt).toLocaleDateString()}
            </p>
            <p className="vs-detail__body">{detail.body}</p>
            {detail.hasReward && (
              <>
                <div className="vs-detail__loot">
                  {rewardsOf(detail).map(([key, amount]) => <RewardChip key={key} resKey={key} amount={amount} />)}
                  {materialsOf(detail).map(([key, amount]) => <MaterialChip key={key} matKey={key} amount={amount} />)}
                </div>
                <button
                  type="button"
                  className="vs-detail__claim"
                  disabled={!!detail.claimedAt || busyId === detail.id}
                  onClick={() => claim(detail)}
                >
                  {detail.claimedAt ? t('common.claimed') : busyId === detail.id ? t('mail.claiming') : t('common.claim')}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
