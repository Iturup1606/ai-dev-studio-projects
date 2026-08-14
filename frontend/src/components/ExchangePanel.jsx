import React, { useEffect, useState, useCallback } from 'react';
import { api } from '../utils/api';
import { useI18n } from '../i18n';
import ResourceIcon from '../components/ResourceIcon';
import { RES_ICON_PATHS } from '../app/gameUiShared';
// Суммы, которые игрок ОТДАЁТ, пишем полностью: fmt() сократил бы 200 000 до
// «200.0К», а точная цифра тут важнее компактности (то же правило, что на
// рынке и в призах рейтинга).
const money = (n) => Math.round(Number(n) || 0).toLocaleString('ru-RU');

/**
 * Обменник (1.9.89) — первая вкладка Базара.
 *
 * Курс, дневные лимиты и рецепты приходят С СЕРВЕРА (backend/exchange.js).
 * Здесь нет ни одной копии курса или лимита: копии серверных формул на клиенте
 * в этом проекте уже приводили к тому, что экран обещал одно, а списывалось
 * другое.
 *
 * Экран показывает результат ДО нажатия — сколько отдашь, сколько получишь и
 * сколько останется от суточного лимита. Обмен необратим, узнавать курс после
 * нажатия поздно.
 */

/** Быстрые доли от остатка: набирать сумму руками на телефоне мучительно. */
const QUICK_PARTS = [0.25, 0.5, 1];

function ResChip({ res, on, onClick, label, side }) {
  return (
    <button
      type="button"
      className={`xchg-chip${on ? ' xchg-chip--on' : ''}`}
      onClick={onClick}
      // Ряды «отдать» и «получить» содержат одинаковые ресурсы — метка обязана
      // различать их, иначе на один и тот же тест-идентификатор попадают двое.
      data-testid={`xchg-${side}-${res}`}
    >
      <ResourceIcon type={res} size="xs" />
      {label}
    </button>
  );
}

export default function ExchangePanel({ userId, resources, user, onUserUpdate }) {
  const { t } = useI18n();
  const [cfg, setCfg] = useState(null);
  const [from, setFrom] = useState('wood');
  const [to, setTo] = useState('gold');
  const [amount, setAmount] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const load = useCallback(() => {
    if (!userId) return;
    api(`/api/exchange/config?userId=${encodeURIComponent(userId)}`)
      .then(setCfg)
      .catch(() => setCfg(null));
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  if (!cfg) return <p className="xchg-loading">{t('common.loading')}</p>;

  // Кровавые рубины лежат ОТДЕЛЬНЫМ полем профиля, а не в resources: искать их
  // рядом с золотом — всегда получать ноль (то же правило, что на сервере).
  const balance = (key) => (key === 'bloodRubies'
    ? Math.floor(Number(user?.bloodRubies) || 0)
    : Math.floor(Number(resources?.[key]) || 0));

  const have = balance(from);
  const rate = cfg.rate;
  const left = cfg.daily.left;
  // Сколько вообще можно отдать прямо сейчас: и склад, и лимит, и кратность курса.
  const maxGive = Math.floor(Math.min(have, left) / rate) * rate;
  const give = Math.min(amount, maxGive);
  const get = Math.floor(give / rate);

  async function swap() {
    if (give <= 0) return;
    setBusy('swap'); setError(''); setDone('');
    try {
      const data = await api('/api/exchange/swap', { userId, from, to, amount: give });
      if (data?.user) onUserUpdate?.(data.user);
      if (data?.exchange) setCfg(data.exchange);
      setAmount(0);
      setDone(t('exchange.swapped', { n: money(get), res: t(`resources.${to}`) }));
    } catch (e) {
      setError(e?.message || t('common.error'));
    } finally {
      setBusy('');
    }
  }

  /** Хватает ли ресурсов на рецепт — та же формула, что и в рендере ниже. */
  function affordableFor(recipe) {
    return Object.entries(recipe.cost).every(([k, v]) => balance(k) >= v);
  }

  async function craft(recipeId) {
    if (busy) return; // уже в процессе — повторный клик по любой кнопке игнорируем
    const recipe = cfg.recipes.find((r) => r.id === recipeId);
    if (!recipe) return;
    setError(''); setDone('');

    // Кнопка больше не disabled физически (см. рендер ниже) — клик долетает
    // всегда, и вот эти два гейта объясняют игроку, ПОЧЕМУ покупка не пройдёт,
    // вместо того чтобы просто ничего не делать. На сервер в обоих случаях
    // не ходим — исход и так известен.
    if (recipe.left <= 0) {
      setError(t('exchange.cardLimitReached'));
      return;
    }
    if (!affordableFor(recipe)) {
      setError(t('exchange.cardNotAffordable'));
      return;
    }

    setBusy(recipeId);
    try {
      const data = await api('/api/exchange/card', { userId, recipeId });
      if (data?.user) onUserUpdate?.(data.user);
      if (data?.exchange) setCfg(data.exchange);
      setDone(t('exchange.crafted'));
    } catch (e) {
      setError(e?.message || t('common.error'));
    } finally {
      setBusy('');
    }
  }

  const capPct = cfg.daily.cap > 0 ? Math.round((left / cfg.daily.cap) * 100) : 0;

  return (
    <div className="xchg" data-testid="exchange-panel">
      {/* ── Обмен ресурсов ── */}
      <section className="xchg-card">
        <header className="xchg-card__head">
          <h3 className="xchg-card__title">{t('exchange.swapTitle')}</h3>
          <span className="xchg-rate">{t('exchange.rate', { n: rate })}</span>
        </header>

        <div className="xchg-swap">
          <div className="xchg-side">
            <span className="xchg-side__cap">{t('exchange.give')}</span>
            <span className="xchg-side__val">
              <ResourceIcon type={from} size="sm" />
              <b>{money(give)}</b>
            </span>
          </div>
          <span className="xchg-arrow" aria-hidden>→</span>
          <div className="xchg-side xchg-side--get">
            <span className="xchg-side__cap">{t('exchange.get')}</span>
            <span className="xchg-side__val">
              <ResourceIcon type={to} size="sm" />
              <b>{money(get)}</b>
            </span>
          </div>
        </div>

        <div className="xchg-row">
          <span className="xchg-row__label">{t('exchange.giveWhat')}</span>
          <div className="xchg-chips">
            {cfg.resources.map((res) => (
              <ResChip
                key={res}
                res={res}
                label={t(`resources.${res}`)}
                side="from"
                on={res === from}
                onClick={() => {
                  setFrom(res);
                  // Менять сам в себя нельзя — уводим приёмник на другой ресурс.
                  if (res === to) setTo(cfg.resources.find((r) => r !== res));
                  setAmount(0);
                }}
              />
            ))}
          </div>
        </div>

        <div className="xchg-row">
          <span className="xchg-row__label">{t('exchange.getWhat')}</span>
          <div className="xchg-chips">
            {cfg.resources.filter((res) => res !== from).map((res) => (
              <ResChip
                key={res}
                res={res}
                label={t(`resources.${res}`)}
                side="to"
                on={res === to}
                onClick={() => setTo(res)}
              />
            ))}
          </div>
        </div>

        <div className="xchg-quick">
          {QUICK_PARTS.map((p) => (
            <button
              key={p}
              type="button"
              className="xchg-quick__btn"
              disabled={maxGive <= 0}
              onClick={() => setAmount(Math.floor((maxGive * p) / rate) * rate)}
            >
              {p === 1 ? t('exchange.all') : `${Math.round(p * 100)}%`}
            </button>
          ))}
          <input
            type="range"
            className="xchg-slider"
            min={0}
            max={Math.max(0, maxGive)}
            step={rate}
            value={give}
            disabled={maxGive <= 0}
            onChange={(e) => setAmount(Number(e.target.value))}
            aria-label={t('exchange.give')}
          />
        </div>

        <footer className="xchg-card__foot">
          <div className="xchg-limit">
            <span className="xchg-limit__text">
              {t('exchange.dailyLeft', { left: money(left), cap: money(cfg.daily.cap) })}
            </span>
            <span className="xchg-limit__bar">
              <i style={{ width: `${capPct}%` }} />
            </span>
          </div>
          <button
            type="button"
            className="btn btn-gold xchg-go"
            data-testid="exchange-swap-btn"
            disabled={give <= 0 || busy === 'swap'}
            onClick={swap}
          >
            {busy === 'swap' ? '…' : t('exchange.swap')}
          </button>
        </footer>
        {maxGive <= 0 && left <= 0 && (
          <p className="xchg-note xchg-note--warn">{t('exchange.limitReached')}</p>
        )}
      </section>

      {/* ── Лавка: карты призыва, алмазы, кровавые рубины ── */}
      <section className="xchg-card">
        <header className="xchg-card__head">
          <h3 className="xchg-card__title">{t('exchange.cardsTitle')}</h3>
        </header>
        <p className="xchg-note">{t('exchange.cardsHint')}</p>

        {cfg.recipes.map((r) => {
          // Что именно выдаёт лот, знает сервер: экран берёт первый ключ из
          // gain и показывает его иконкой — новый лот не потребует правок здесь.
          const [gainKey, gainAmount] = Object.entries(r.gain || {})[0] || [];
          const affordable = affordableFor(r);
          /**
           * У лота два независимых ограничения (2.0.8): свой суточный лимит
           * покупок и — у рубинов — общий дневной потолок НАЧИСЛЕНИЯ, который
           * игрок мог выбрать в боях. Раньше показывали только первый, и лот с
           * надписью «2 из 2 сегодня» молча отбивал крафт: со стороны это
           * выглядело как чужой лимит, общий на всех игроков.
           */
          const capBlocked = !!r.gainCapBlocked;
          const blocked = r.left <= 0 || capBlocked;
          return (
            <div className="xchg-recipe" key={r.id} data-testid={`exchange-recipe-${r.id}`}>
              <img className="xchg-recipe__img" src={RES_ICON_PATHS[gainKey] || RES_ICON_PATHS.summonCards} alt="" />
              <div className="xchg-recipe__body">
                <span className="xchg-recipe__name">
                  {t(`exchange.recipe.${r.id}`)}
                  {/* Выдача — значком и числом, без повторения названия:
                      у лотов «Алмазы» и «Кровавые рубины» подпись иначе
                      читалась бы как «Алмазы +100 Алмазы». */}
                  <b className="xchg-recipe__gain">
                    <ResourceIcon type={gainKey} size="xs" />
                    +{money(gainAmount)}
                  </b>
                </span>
                <span className="xchg-recipe__cost">
                  {Object.entries(r.cost).map(([k, v]) => (
                    <span key={k} className={balance(k) >= v ? '' : 'xchg-lack'}>
                      <ResourceIcon type={k} size="xs" />
                      {money(v)}
                    </span>
                  ))}
                </span>
                <span className="xchg-recipe__note">
                  {t(`exchange.recipeNote.${r.id}`)}
                  {' · '}
                  {t('exchange.lotLeft', { left: r.left, cap: r.limit })}
                </span>
                {/* Остаток общего дневного потолка — только у лотов, которых он
                    касается: иначе строка появилась бы у всех и запутала. */}
                {r.gainCapTotal != null && (
                  <span className={`xchg-recipe__cap${capBlocked ? ' xchg-recipe__cap--blocked' : ''}`}>
                    {t('exchange.gainCapLeft', {
                      left: money(r.gainCapLeft ?? 0),
                      cap: money(r.gainCapTotal),
                    })}
                  </span>
                )}
              </div>
              <button
                type="button"
                className={`btn btn-small${r.id === 'surplus' ? ' btn-gold' : ''}${(!affordable || blocked) ? ' xchg-recipe--blocked' : ''}`}
                data-testid={`exchange-craft-${r.id}`}
                aria-disabled={!affordable || blocked || busy === r.id}
                onClick={() => craft(r.id)}
              >
                {busy === r.id ? '…' : t('exchange.craft')}
              </button>
            </div>
          );
        })}
      </section>

      {error && <p className="xchg-error" data-testid="exchange-error">{error}</p>}
      {done && <p className="xchg-done">{done}</p>}
    </div>
  );
}
