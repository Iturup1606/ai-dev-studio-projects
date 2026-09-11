import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api';
import { normalizeAppError } from '../utils/gameFormat';
import { heroPortraitUrl } from '../data/heroesCatalog';
import { heroDisplayName } from '../utils/heroName';
import ModalSheet from './ModalSheet';
import GameButton from './GameButton';
import './HeroFusionSheet.css';

/**
 * Окно повышения звезды (2.0.21, ТЗ владельца).
 *
 * Звезда стоит двух разных вещей, и экран честно показывает обе:
 *   • сверху — КАРТЫ того же героя со счётчиком «есть N из M». Вторым
 *     экземпляром герой в коллекцию не попадает, он приходит картой, поэтому
 *     дубликаты живут именно тут;
 *   • снизу — ГЕРОИ, которых можно отдать. Их сервер уже отфильтровал: без
 *     звёзд, без прокачки, без вещей и не в отряде. Клиент не решает, кого
 *     можно жечь, — иначе рано или поздно предложит игроку сжечь любимца.
 *
 * Каждый кандидат показан портретом, а не безликой картой: игрок отдаёт героя
 * навсегда и должен видеть, кого именно.
 */
export default function HeroFusionSheet({ userId, hero, onClose, onUserUpdate, onDone, inline = false }) {
  const { t } = useI18n();
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState([]);
  // Карты-жертвы: сколько каких выбрано, { templateId: count }.
  const [pickedCards, setPickedCards] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const d = await api(`/api/hero/fusion-candidates/${userId}/${hero.uid}`, null, 'GET');
        if (alive) setData(d);
      } catch (e) { if (alive) setError(normalizeAppError(e, t)); }
    })();
    return () => { alive = false; };
  }, [userId, hero.uid, t]);

  const need = data?.need || { sameHeroes: 0, otherHeroes: 0, otherRarity: null };
  const cards = data?.cards || { have: 0, need: 0 };
  const candidates = data?.heroes || [];
  const cardCandidates = data?.cardHeroes || [];
  const cardsGiven = Object.values(pickedCards).reduce((sum, n) => sum + n, 0);
  const enoughCards = cards.have >= cards.need;
  // Карты и герои считаются вместе: две карты и ноль героев так же законны,
  // как наоборот.
  const ready = enoughCards && picked.length + cardsGiven === need.otherHeroes;

  const pickedSet = useMemo(() => new Set(picked), [picked]);

  function toggle(uid) {
    setError('');
    setPicked((prev) => {
      if (prev.includes(uid)) return prev.filter((x) => x !== uid);
      // Больше нужного не набрать: лишний выбор игрок бы всё равно потерял на
      // отказе сервера, а так он сразу видит границу.
      if (prev.length + cardsGiven >= need.otherHeroes) return prev;
      return [...prev, uid];
    });
  }

  /** Карту можно отдать несколько раз подряд — их у игрока бывает по нескольку. */
  function toggleCard(tpl, have) {
    setError('');
    setPickedCards((prev) => {
      const cur = prev[tpl] || 0;
      // По кругу: 0 → 1 → … → have → 0. Так игрок и добирает, и сбрасывает
      // одним пальцем, без отдельной кнопки «минус».
      if (cur >= have || picked.length + cardsGiven >= need.otherHeroes) {
        const next = { ...prev };
        delete next[tpl];
        return next;
      }
      return { ...prev, [tpl]: cur + 1 };
    });
  }

  async function fuse() {
    if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      const res = await api('/api/hero/fuse', {
        userId, heroUid: hero.uid, sacrificeUids: picked, sacrificeCards: pickedCards,
      });
      // Профиль первым: звезда и коллекция на экране должны обновиться сразу,
      // без ручной перезагрузки страницы.
      onUserUpdate?.(res.user);
      onDone?.(res);
      // Список кандидатов пересобираем: отданные герои исчезли, карт стало
      // меньше, а требования выросли вместе со звездой. Без этого окно осталось
      // бы с прежними данными и предлагало отдать тех, кого уже нет.
      setPicked([]);
      setPickedCards({});
      try {
        setData(await api(`/api/hero/fusion-candidates/${userId}/${hero.uid}`, null, 'GET'));
      } catch { /* окно закроется или обновится при следующем открытии */ }
      onClose?.();
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <div className={`fusion${inline ? ' fusion--inline' : ''}`}>
        {/* Цена звезды — первым делом: игрок должен понимать, что отдаёт. */}
        <p className="fusion__price">
          {t('fusion.price', { cards: need.sameHeroes, heroes: need.otherHeroes })}
          {need.otherRarity && <b className="fusion__legendary"> {t('fusion.legendaryOnly')}</b>}
        </p>

        <section className="fusion__block">
          <h4 className="fusion__blockTitle">{t('fusion.cardsTitle')}</h4>
          <div className={`fusion__cards${enoughCards ? ' is-ok' : ' is-missing'}`}>
            <img src={heroPortraitUrl(hero.templateId)} alt="" aria-hidden />
            <div>
              <span className="fusion__cardsName">{heroDisplayName(t, hero)}</span>
              <b className="fusion__cardsCount">{cards.have} / {cards.need}</b>
            </div>
            <span className="fusion__cardsMark" aria-hidden>{enoughCards ? '✓' : '!'}</span>
          </div>
          {!enoughCards && <p className="fusion__hint">{t('fusion.needCards')}</p>}
        </section>

        <section className="fusion__block">
          <h4 className="fusion__blockTitle">
            {t('fusion.heroesTitle')}
            <span className="fusion__counter">{picked.length + cardsGiven} / {need.otherHeroes}</span>
          </h4>
          {!candidates.length && <p className="fusion__hint">{t('fusion.noCandidates')}</p>}
          <div className="fusion__grid">
            {/* Карты идут первыми: их обычно меньше и они «дешевле» для игрока,
                чем живой герой из коллекции. */}
            {cardCandidates.map((c) => (
              <button
                key={`card-${c.templateId}`}
                type="button"
                className={`fusion__hero fusion__hero--card${pickedCards[c.templateId] ? ' is-picked' : ''} rarity-${c.rarity || 'common'}`}
                onClick={() => toggleCard(c.templateId, c.count)}
              >
                <img src={heroPortraitUrl(c.templateId)} alt="" aria-hidden loading="lazy" />
                <span className="fusion__heroName">{heroDisplayName(t, c)}</span>
                <span className="fusion__cardBadge">×{c.count}</span>
                {!!pickedCards[c.templateId] && (
                  <span className="fusion__picked" aria-hidden>{pickedCards[c.templateId]}</span>
                )}
              </button>
            ))}
            {candidates.map((c) => (
              <button
                key={c.uid}
                type="button"
                className={`fusion__hero${pickedSet.has(c.uid) ? ' is-picked' : ''} rarity-${c.rarity || 'common'}`}
                onClick={() => toggle(c.uid)}
              >
                <img src={heroPortraitUrl(c.templateId)} alt="" aria-hidden loading="lazy" />
                <span className="fusion__heroName">{heroDisplayName(t, c)}</span>
                {pickedSet.has(c.uid) && <span className="fusion__picked" aria-hidden>✓</span>}
              </button>
            ))}
          </div>
        </section>

        {error && <p className="fusion__error">{error}</p>}

        <GameButton type="button" className="btn btn-gold fusion__cta" disabled={!ready || busy} onClick={fuse}>
          {busy ? '…' : t('fusion.action', { n: (hero.stars || 1) + 1 })}
        </GameButton>
        {/* Предупреждение у самой кнопки: отданных героев не вернуть. */}
      <p className="fusion__warn">{t('fusion.warn')}</p>
    </div>
  );

  // 2.0.21 (замечание владельца: «при нажатии звезды сразу появляется всё, что
  // надо, а не нажимать опять слияние»). Во вкладке героя окно лишнее: игрок уже
  // пришёл именно за звездой. Модалка осталась для вызова из других мест.
  if (inline) return body;
  return (
    <ModalSheet title={t('fusion.title', { name: heroDisplayName(t, hero) })} icon="★" onClose={onClose}>
      {body}
    </ModalSheet>
  );
}
