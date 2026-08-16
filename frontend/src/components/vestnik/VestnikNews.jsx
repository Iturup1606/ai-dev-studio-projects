import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { api } from '../../utils/api.js';
import { NEWS_BANNER } from './vestnikAssets';

const CATEGORIES = ['main', 'events', 'updates'];

function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Новости «Вестника».
 *
 * Ленту НЕ пишем руками в коде: событийная карточка собирается из живого
 * состояния мирового босса (таймер идёт по серверу), а остальные — из писем
 * типа `news`, которые рассылает админка. Поэтому здесь не бывает новости,
 * которой нет в игре, и таймер не расходится с реальным окном события.
 */
export default function VestnikNews({ userId, onOpenWorldBoss }) {
  const { t } = useI18n();
  const [category, setCategory] = useState('main');
  const [boss, setBoss] = useState(null);
  const [letters, setLetters] = useState([]);
  const [tick, setTick] = useState(0);
  // Момент, когда пришёл ответ сервера. Сервер отдаёт остаток окна ОДНИМ
  // числом, поэтому без точки отсчёта таймер стоял на месте: секундный тик
  // перерисовывал компонент, но msUntilNext оставался тем же значением, и
  // игрок видел застывшие часы.
  const [fetchedAt, setFetchedAt] = useState(0);

  useEffect(() => {
    let active = true;
    api(`/api/world-boss/state/${userId}`, null, { method: 'GET' })
      .then((d) => { if (active) { setBoss(d); setFetchedAt(Date.now()); } })
      .catch(() => { /* событие может быть закрыто — карточки просто не будет */ });
    api(`/api/mail/${userId}`)
      .then((d) => { if (active) setLetters((d.messages || []).filter((m) => m.type === 'news')); })
      .catch(() => { /* почта покажет свою ошибку на своей вкладке */ });
    return () => { active = false; };
  }, [userId]);

  // Таймер до окна тикает локально — дёргать сервер каждую секунду незачем.
  useEffect(() => {
    if (!boss) return undefined;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [boss]);

  const bossCard = useMemo(() => {
    if (!boss?.window) return null;
    const name = boss.boss?.nameKey ? t(boss.boss.nameKey) : boss.boss?.name;
    return {
      id: 'world-boss',
      category: 'events',
      banner: NEWS_BANNER.worldBoss,
      title: t('vestnik.news.worldBossTitle'),
      text: t('vestnik.news.worldBossText', { name }),
      // Остаток считаем от момента ответа — иначе часы стоят.
      countdown: Math.max(0, (boss.window.active ? boss.window.msLeft : boss.window.msUntilNext)
        - (fetchedAt ? Date.now() - fetchedAt : 0)),
      countdownLabel: boss.window.active ? t('vestnik.news.endsIn') : t('vestnik.news.startsIn'),
      cta: t('vestnik.news.go'),
      onCta: onOpenWorldBoss,
      pinned: true,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boss, fetchedAt, tick, t, onOpenWorldBoss]);

  const letterCards = useMemo(() => letters.map((m) => ({
    id: m.id,
    category: 'updates',
    banner: NEWS_BANNER.update,
    title: m.title,
    text: m.body,
    date: m.createdAt,
  })), [letters]);

  const cards = useMemo(() => {
    const all = [bossCard, ...letterCards].filter(Boolean);
    if (category === 'main') return all;
    return all.filter((c) => c.category === category);
  }, [bossCard, letterCards, category]);

  return (
    <div className="vs-news">
      <div className="vs-filters" role="tablist" aria-label={t('vestnik.news.categories')}>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={category === c}
            className={`vs-filter vs-filter--text ${category === c ? 'is-active' : ''}`}
            onClick={() => setCategory(c)}
          >
            {t(`vestnik.news.cat.${c}`)}
          </button>
        ))}
      </div>

      <div className="vs-scroll">
        {!cards.length && <p className="vs-empty">{t('vestnik.news.empty')}</p>}

        {cards.map((card, i) => (card.pinned ? (
          <article key={card.id} className="vs-news-hero">
            {/* Первая карточка грузится сразу, остальные лениво (спека пакета). */}
            <img className="vs-news-hero__banner" src={card.banner} alt="" loading={i === 0 ? 'eager' : 'lazy'} />
            <span className="vs-news-hero__crown" aria-hidden>♛</span>
            <div className="vs-news-hero__body">
              <h3 className="vs-news-hero__title">{card.title}</h3>
              {card.countdown != null && (
                <p className="vs-news-hero__timer">
                  <span>{card.countdownLabel}</span>
                  <b>{clock(card.countdown)}</b>
                </p>
              )}
              <p className="vs-news-hero__text">{card.text}</p>
              {card.onCta && (
                <button type="button" className="vs-news-hero__cta" onClick={card.onCta}>{card.cta}</button>
              )}
            </div>
          </article>
        ) : (
          <article key={card.id} className="vs-news-row">
            <img className="vs-news-row__banner" src={card.banner} alt="" loading="lazy" />
            <div className="vs-news-row__body">
              <span className="vs-news-row__tag">{t(`vestnik.news.cat.${card.category}`)}</span>
              <h4 className="vs-news-row__title">{card.title}</h4>
              {card.date && <span className="vs-news-row__date">{new Date(card.date).toLocaleDateString()}</span>}
              <p className="vs-news-row__text">{card.text}</p>
            </div>
          </article>
        )))}
      </div>
    </div>
  );
}
