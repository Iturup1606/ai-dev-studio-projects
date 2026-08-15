import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { useConfirm } from './ConfirmDialog';
import { uiAsset } from '../utils/imageAssets';
import './BuildersPanel.css';

/**
 * Портреты строителей. Файлы генерируются по docs/BUILDERS-ART-PROMPTS.md;
 * пока их нет, панель показывает эмодзи-заглушку и не ломается.
 */
const BUILDER_ART = [
  uiAsset('/images/ui/builders/builder-1.webp'),
  uiAsset('/images/ui/builders/builder-2.webp'),
  uiAsset('/images/ui/builders/builder-3.webp'),
];

/**
 * СТРОИТЕЛИ (2.0.9, жалоба игроков «строителей мало»).
 *
 * Слоты стройки существовали с 1.9.38, но экрана у них не было: игрок видел
 * две очереди на карте города и не знал ни того, что второй слот открылся за
 * уровень замка, ни того, что есть третий. Роут /api/building/buy-slot жил в
 * коде без единой кнопки — купить строителя было физически негде.
 *
 * Теперь это отдельная комната замка: видно всех строителей, кто чем занят и
 * что нужно, чтобы открыть следующего.
 *
 * Числа — ТОЛЬКО с сервера (constructionSlotsMax, thirdSlotCost): цена и
 * условие открытия живут в backend/economy-features.js, и копия здесь
 * разъехалась бы с ними при первой же правке баланса.
 */
export default function BuildersPanel({
  user,
  userId,
  onUserUpdate,
  resources,
  onNavigateBuildings,
}) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /**
   * Портреты, которые не загрузились. Значок-заглушка рисуется ТОЛЬКО для них:
   * пока он висел поверх всегда, готовый арт перечёркивался молотком по центру.
   */
  const [artFailed, setArtFailed] = useState(() => new Set());

  const maxSlots = user?.constructionSlotsMax || 1;
  const thirdCost = user?.thirdSlotCost || 0;
  const secondLevel = user?.secondSlotCastleLevel || 5;
  const castleLevel = user?.castleLevel || 1;
  const crystals = Math.floor(resources?.crystals ?? user?.resources?.crystals ?? 0);

  /** Очередь каждого слота: чем занят строитель прямо сейчас. */
  const queues = [
    user?.constructionQueue || null,
    user?.constructionQueue2 || null,
    user?.constructionQueue3 || null,
  ];

  /**
   * Состояние слота (2.0.9, исправление).
   *
   * Считать «открыт, если номер меньше количества» нельзя: слоты независимы.
   * Первый есть всегда, второй открывает уровень замка, третий — покупка. У
   * игрока с замком ниже пятого и купленным третьим слотом старая проверка
   * показывала купленного строителя всё ещё запертым, а второго — доступным,
   * хотя всё ровно наоборот.
   */
  const slotOpen = (i) => {
    if (i === 0) return true;
    if (i === 1) return castleLevel >= secondLevel;
    return !!user?.thirdBuildSlot;
  };

  const slotState = (i) => {
    if (slotOpen(i)) return queues[i] ? 'busy' : 'free';
    return i === 1 ? 'locked-level' : 'locked-buy';
  };

  const timeLeft = (q) => {
    if (!q?.finishAt) return '';
    const sec = Math.max(0, Math.round((q.finishAt - Date.now()) / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h >= 24) return t('builders.daysLeft', { d: Math.floor(h / 24), h: h % 24 });
    return h > 0 ? t('builders.hoursLeft', { h, m }) : t('builders.minutesLeft', { m: Math.max(1, m) });
  };

  async function hireThird() {
    if (busy || crystals < thirdCost) return;
    const ok = await confirm({
      title: t('builders.hireTitle'),
      message: t('builders.hireMsg', { n: fmt(thirdCost) }),
      confirmLabel: t('builders.hire'),
    });
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/building/buy-slot', { userId });
      onUserUpdate?.(data.user);
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="builders">
      <p className="builders__hint">{t('builders.hint')}</p>

      <div className="builders__list">
        {[0, 1, 2].map((i) => {
          const state = slotState(i);
          const q = queues[i];
          const locked = state === 'locked-level' || state === 'locked-buy';
          return (
            <article key={i} className={`builders__slot is-${state}`} data-testid={`builder-slot-${i + 1}`}>
              {/*
                Портрет строителя. Пока арта нет — эмодзи-заглушка: панель
                должна работать до того, как приедут картинки. Как только файл
                появится по адресу из BUILDER_ART, он подхватится сам
                (промты — docs/BUILDERS-ART-PROMPTS.md).
              */}
              <div className={`builders__avatar${locked ? ' is-locked' : ''}`} aria-hidden>
                <img
                  src={BUILDER_ART[i]}
                  alt=""
                  onError={() => setArtFailed((prev) => new Set(prev).add(i))}
                />
                {artFailed.has(i) && (
                  <span className="builders__avatar-fallback">{locked ? '🔒' : '🔨'}</span>
                )}
              </div>

              <div className="builders__body">
                {/* Имя, а под ним номер слота мелким: имя опознаётся быстрее,
                    но порядок слотов игроку тоже нужен — по нему он понимает,
                    какой из трёх откроется следующим. */}
                <p className="builders__name">
                  {t(`builders.name${i + 1}`)}
                  <span className="builders__slot-no">{t('builders.slotN', { n: i + 1 })}</span>
                </p>

                {state === 'free' && <p className="builders__status is-free">{t('builders.free')}</p>}

                {state === 'busy' && (
                  <>
                    <p className="builders__status is-busy">
                      {q.type === 'castle' ? t('builders.busyCastle') : t('builders.busyBuilding')}
                      {q.targetLevel ? ` · ${t('builders.toLevel', { n: q.targetLevel })}` : ''}
                    </p>
                    <p className="builders__time">{timeLeft(q)}</p>
                  </>
                )}

                {state === 'locked-level' && (
                  <p className="builders__status is-locked">
                    {t('builders.needCastle', { n: secondLevel, cur: castleLevel })}
                  </p>
                )}

                {state === 'locked-buy' && (
                  <p className="builders__status is-locked">{t('builders.hireHint')}</p>
                )}
              </div>

              {state === 'locked-buy' && (
                <button
                  type="button"
                  className={`btn btn-small builders__hire${crystals < thirdCost ? ' is-poor' : ''}`}
                  onClick={hireThird}
                  disabled={busy}
                  data-testid="builder-hire"
                >
                  {busy ? '…' : (
                    <>
                      <ResourceIcon type="crystals" size="xs" /> {fmt(thirdCost)}
                    </>
                  )}
                </button>
              )}
            </article>
          );
        })}
      </div>

      {error && <p className="builders__error">{error}</p>}

      {/* Из комнаты — сразу к стройке: смотреть на свободного строителя и не
          иметь пути к зданиям было бы издевательством. */}
      {onNavigateBuildings && (
        <button type="button" className="btn btn-gold builders__cta" onClick={onNavigateBuildings}>
          {t('builders.toBuildings')}
        </button>
      )}
    </div>
  );
}
