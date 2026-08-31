import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { AllianceEmblem } from './AllianceEmblem';
import { allianceIcon } from '../utils/allianceAssetsV3';
import AllianceDonateSheet from './AllianceDonateSheet';
import './AllianceRedesignStage.css';

/**
 * «Обзор» альянса по макету редизайна (design-previews/alliance-redesign) —
 * этап 1: баннер, четыре карточки-вкладки, кольца «Твоя активность сегодня»,
 * казна с кнопкой DONATE и нижний ряд (Задания / События / Настройки).
 *
 * В отличие от прежнего AllianceOverviewPanel экран НЕ сидит на нарисованном
 * фоне-сетке: это обычная потоковая вёрстка по дизайн-системе партнёра
 * (токены и метрики — в AllianceRedesignStage.css, извлечены в DESIGN.md).
 *
 * Что СОЗНАТЕЛЬНО сохранено из прежнего обзора, потому что это живые механики,
 * а не украшение: помощь соратникам (help/click — кольцо «Помощь» само кнопка),
 * недельная шкала с тремя сундуками (activity/claim), объявление (правят
 * офицеры и Магистр), витрина соперничества и лист вклада в казну. Их
 * редизайн — следующие этапы, здесь они просто одеты в карточки системы.
 */

// Максимальный уровень альянса — backend/alliance-config.js MAX_ALLIANCE_LEVEL.
// На нём вместо полосы опыта показываем состояние «MAX».
const ALLIANCE_MAX_LEVEL = 30;

// Планка и карточка казны: четыре мягких ресурса + алмазы (ими оплачиваются
// высокие уровни зданий и технологий).
const TREASURY_RES = ['gold', 'wood', 'stone', 'iron', 'crystals'];

// Карточки-вкладки: арт — существующие иконки пакета v4 (новый арт — отдельный
// этап). Порядок по макету: обзор, участники, битвы, развитие.
const NAV_CARDS = [
  { id: 'overview', icon: 'glory' },
  { id: 'members', icon: 'members-count' },
  { id: 'battles', icon: 'alliance-war-banners' },
  { id: 'development', icon: 'building-council' },
];

// Кольца активности: статусные цвета строго по дизайн-системе — арена
// зелёная, босс янтарная, помощь синяя, и нигде больше эти цвета не идут.
const RINGS = [
  { key: 'arena', icon: 'arena', color: 'var(--alrd-green)' },
  { key: 'boss', icon: 'world-boss', color: 'var(--alrd-amber)' },
  { key: 'help', icon: 'alliance-help', color: 'var(--alrd-blue)' },
];

// Геометрия кольца из дизайн-системы: viewBox 100, r=43 → длина окружности.
const RING_C = 2 * Math.PI * 43;

/** Ромб-заклёпка на грани карточки — сквозной мотив системы. */
function Diamond() {
  return <span className="alrd__diamond" aria-hidden />;
}

/** Заголовок секции с флеронами (градиентные линии по бокам). */
function CardTitle({ children }) {
  return (
    <div className="alrd__card-title-wrap">
      <span className="alrd__flourish" aria-hidden />
      <span className="alrd__card-title">{children}</span>
      <span className="alrd__flourish alrd__flourish--r" aria-hidden />
    </div>
  );
}

/** Баннер: герб, [TAG] название, уровень, состав и полоса опыта альянса. */
function AllianceBanner({ guild, t }) {
  const level = guild?.level || 1;
  const isMax = level >= ALLIANCE_MAX_LEVEL;
  // Порог уровня у клана произвольного масштаба (у ур.2 это 578/696, у ур.23 —
  // 18489/237279), поэтому только доля без каких-либо предположений о
  // диапазоне — и защита от деления на ноль.
  const gloryXp = Number(guild?.gloryXp) || 0;
  const gloryXpNext = Number(guild?.gloryXpNext) || 0;
  const xpPct = !isMax && gloryXpNext > 0
    ? Math.max(0, Math.min(100, (gloryXp / gloryXpNext) * 100))
    : 0;
  return (
    <div className="alrd__banner">
      <Diamond />
      <div className="alrd__banner-row">
        <div className="alrd__banner-emblem">
          <AllianceEmblem emblem={guild?.emblem} size={92} />
        </div>
        <div className="alrd__banner-body">
          <div className="alrd__b-name">[{guild?.tag}] {guild?.name}</div>
          <div className="alrd__b-row">
            <span className="alrd__b-lvl">{level}</span>
            <span>{t('alliance.banner.level')}</span>
          </div>
          <div className="alrd__b-row">
            <img src={allianceIcon('members-count')} alt="" aria-hidden />
            <span><b>{guild?.memberCount ?? 0}</b> / {guild?.maxMembers ?? 0}</span>
            <span>{t('alliance.sections.members')}</span>
          </div>
          {/* Слава и мощь — компактно той же строкой: в макете их нет, но
              игроки привыкли видеть оба показателя на обзоре. */}
          <div className="alrd__b-row alrd__b-stats">
            <img src={allianceIcon('glory')} alt="" aria-hidden />
            <span><b>{fmt(Number(guild?.glory) || 0)}</b></span>
            <span>{t('alliance.overview.glory')}</span>
            <img src={allianceIcon('power')} alt="" aria-hidden />
            <span><b>{fmt(Number(guild?.totalPower) || 0)}</b></span>
            <span>{t('alliance.overview.power')}</span>
          </div>
          {isMax ? (
            <div className="alrd__b-xp-label alrd__b-xp-max">{t('alliance.banner.maxLevel')}</div>
          ) : (
            <>
              <div
                className="alrd__b-xp-track"
                role="progressbar"
                aria-valuenow={Math.floor(gloryXp)}
                aria-valuemin={0}
                aria-valuemax={Math.floor(gloryXpNext)}
              >
                <i className="alrd__b-xp-fill" style={{ width: `${xpPct}%` }} />
              </div>
              <div className="alrd__b-xp-label">
                {t('alliance.banner.xp', { used: fmt(gloryXp), next: fmt(gloryXpNext) })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Одно кольцо активности: прогресс used/max + иконка + значение. */
function RingStat({ ring, cell, label, onClick, disabled }) {
  const used = Math.max(0, Number(cell?.used) || 0);
  const max = Math.max(0, Number(cell?.max) || 0);
  // max бывает разным (арена 10 или 15 у Elite) — никаких констант, только
  // данные гильдии; max=0 — штатное «нет данных», кольцо пустое, а не NaN.
  const pct = max > 0 ? Math.max(0, Math.min(1, used / max)) : 0;
  const inner = (
    <>
      <span className="alrd__ring-label">{label}</span>
      <span
        className="alrd__ring-wrap"
        role="progressbar"
        aria-valuenow={used}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        <svg viewBox="0 0 100 100" aria-hidden>
          <circle className="alrd__ring-track" cx="50" cy="50" r="43" fill="none" strokeWidth="8" />
          <circle
            cx="50" cy="50" r="43" fill="none" strokeWidth="8"
            stroke={ring.color} strokeLinecap="round"
            strokeDasharray={RING_C.toFixed(1)}
            strokeDashoffset={(RING_C * (1 - pct)).toFixed(1)}
          />
        </svg>
        <img src={allianceIcon(ring.icon)} alt="" aria-hidden />
      </span>
      <span className="alrd__ring-value">{used} / {max}</span>
    </>
  );
  // «Помощь» — не просто счётчик, а кнопка: нажатие помогает всем, кто ждёт.
  if (onClick) {
    return (
      <button
        type="button"
        className="alrd__ring-col alrd__ring-col--btn"
        disabled={disabled}
        onClick={onClick}
      >
        {inner}
      </button>
    );
  }
  return <div className="alrd__ring-col">{inner}</div>;
}

/** Место альянса, разрыв до следующего и топ вкладчиков (перенесено из
 *  AllianceOverviewPanel 1.9.40 без изменений логики — только одето в
 *  дизайн-систему; рейтинг по-прежнему живёт в общей вкладке рейтингов). */
function RivalryStrip({ rivalry, t }) {
  if (!rivalry || !rivalry.standing) return null;
  const { standing, goal, contributions } = rivalry;
  if (!standing.rank) return null;
  const pct = goal && goal.target ? Math.min(100, Math.round((goal.raw / goal.target) * 100)) : 0;
  return (
    <div className="al-rivalry">
      <div className="al-rivalry__row">
        <span className="al-rivalry__rank">#{standing.rank}</span>
        <span className="al-rivalry__glory">{t('alliance.rivalry.glory', { n: fmt(standing.glory) })}</span>
        {standing.ahead ? (
          <span className="al-rivalry__gap">
            {t('alliance.rivalry.toNext', { n: fmt(standing.ahead.gap), name: standing.ahead.name })}
          </span>
        ) : (
          <span className="al-rivalry__gap al-rivalry__gap--top">{t('alliance.rivalry.first')}</span>
        )}
      </div>
      {standing.behind && (
        <p className="al-rivalry__behind">
          {t('alliance.rivalry.chasedBy', { n: fmt(standing.behind.gap), name: standing.behind.name })}
        </p>
      )}
      {goal && (
        <div className="al-rivalry__goal">
          <span className="al-rivalry__goal-label">
            {t('alliance.rivalry.weekGoal')} {fmt(goal.raw)}/{fmt(goal.target)}
          </span>
          <div className="al-rivalry__goal-track">
            <div className="al-rivalry__goal-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}
      {!!(contributions || []).length && (
        <ol className="al-rivalry__top">
          {contributions.slice(0, 3).map((c, i) => (
            <li key={c.userId}>
              <b>{i + 1}.</b> <span className="al-rivalry__uid">{c.userId.replace(/^guest_/, '')}</span>
              <em>{fmt(c.points)}</em>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export default function AllianceRedesignStage({
  userId,
  guild,
  resources,
  canManage = false,
  onHome,
  onTab,
  onUpdate,
  onUserUpdate,
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  // Короткие подтверждения действий (помощь / клейм сундука) — рядом с местом
  // действия: молчаливый тап читался как «игра съела клик».
  const [helpMsg, setHelpMsg] = useState('');
  const [chestMsg, setChestMsg] = useState('');
  const [donateOpen, setDonateOpen] = useState(false);
  const [editAnnounce, setEditAnnounce] = useState(false);
  const [draft, setDraft] = useState(guild?.announcement?.text || '');

  const today = guild?.today || {};
  const activity = guild?.activity || {};
  const chests = activity.chests || [];
  const stars = activity.totalStars || 0;
  const target = activity.target || 1;
  const weekPct = Math.max(0, Math.min(100, Math.round((stars / target) * 100)));

  // «Казна полна»: ресурс на потолке (вместимость от уровня Сокровищницы
  // приезжает в treasuryCap). Донат в полную казну сервер молча отсекает —
  // без индикатора игрок не понимает, почему вклад не идёт.
  const cap = typeof guild?.treasuryCap === 'number' ? guild.treasuryCap : null;
  const isFull = (res) => cap != null && cap > 0 && (guild?.treasury?.[res] || 0) >= cap;
  const anyFull = TREASURY_RES.some(isFull);

  /** «Помощь» соратникам — кольцо само кнопка (механика прежнего обзора). */
  async function helpAll() {
    if (busy) return;
    setBusy('help');
    setError('');
    setHelpMsg('');
    try {
      const data = await api('/api/alliance/help/click', { userId });
      if (data.alliance) onUpdate?.(data.alliance);
      if (data.user) onUserUpdate?.(data.user);
      // helped/secReduced сервер отдаёт всегда — скажем, чем кончился тап,
      // вместо молчания «число не изменилось — сработало ли?».
      const helped = Number(data?.helped) || 0;
      setHelpMsg(helped > 0
        ? t('alliance.overview.helpedMsg', { n: helped, min: Math.max(1, Math.round((Number(data?.secReduced) || 0) / 60)) })
        : t('alliance.overview.helpNoneMsg'));
      window.setTimeout(() => setHelpMsg(''), 3000);
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setBusy('');
    }
  }

  /** Клейм недельного сундука — офицеры и Магистр, с указанием порога. */
  async function claimChest(tierId) {
    if (busy) return;
    setBusy(tierId);
    setError('');
    setChestMsg('');
    try {
      const data = await api('/api/alliance/activity/claim', { userId, tierId });
      if (data.alliance) onUpdate?.(data.alliance);
      // Сундук падает в общие сундуки альянса (забираются в «Развитии») —
      // без подсказки офицер не понимал, куда он делся.
      setChestMsg(t('alliance.overview.chestSentMsg'));
      window.setTimeout(() => setChestMsg(''), 3500);
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setBusy('');
    }
  }

  async function saveAnnouncement() {
    setBusy('announce');
    setError('');
    try {
      const data = await api('/api/alliance/announcement', { userId, text: draft });
      if (data.alliance) onUpdate?.(data.alliance);
      setEditAnnounce(false);
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="alrd">
      {error && <p className="alrd__error">{error}</p>}
      {donateOpen && (
        <AllianceDonateSheet
          userId={userId}
          guild={guild}
          resources={resources}
          onUpdate={onUpdate}
          onUserUpdate={onUserUpdate}
          onClose={() => setDonateOpen(false)}
        />
      )}

      {/* 1. Планка ресурсов: «домой» и казна альянса (свои ресурсы внутри
          альянса не показываем — там важен общий котёл). */}
      <div className="alrd__resbar">
        <Diamond />
        <button
          type="button"
          className="alrd__home"
          onClick={onHome}
          aria-label={t('alliance.topBar.home')}
        >
          <span aria-hidden>‹</span> {t('alliance.topBar.home')}
        </button>
        {TREASURY_RES.map((res) => (
          <span key={res} className="alrd__res">
            <ResourceIcon type={res} size="sm" />
            <b>{fmt(Math.floor(guild?.treasury?.[res] || 0))}</b>
          </span>
        ))}
      </div>

      {/* 2. Баннер альянса. */}
      <AllianceBanner guild={guild} t={t} />

      {/* 3. Четыре карточки-вкладки. Обзор — текущий экран, помечен
          aria-current; нажатие на него безопасно (переключает «в себя»). */}
      <div className="alrd__navcards">
        {NAV_CARDS.map((card) => (
          <button
            key={card.id}
            type="button"
            className={`alrd__navcard${card.id === 'overview' ? ' is-current' : ''}`}
            onClick={() => onTab?.(card.id)}
            aria-current={card.id === 'overview' ? 'page' : undefined}
          >
            <Diamond />
            <img src={allianceIcon(card.icon)} alt="" aria-hidden />
            <span>{t(`alliance.sections.${card.id}`)}</span>
            <span className="alrd__navcard-bottom-diamond" aria-hidden />
          </button>
        ))}
      </div>

      {/* 4. Твоя активность сегодня: счётчики ПЕРСОНАЛЬНЫЕ (лимиты игрока),
          а не альянса — подпись не должна обещать общую сводку. */}
      <div className="alrd__card">
        <Diamond />
        <CardTitle>{t('alliance.today.personalTitle')}</CardTitle>
        <div className="alrd__rings">
          {RINGS.map((ring) => (
            <RingStat
              key={ring.key}
              ring={ring}
              cell={today[ring.key]}
              label={t(`alliance.overview.today_${ring.key}`)}
              disabled={Boolean(busy)}
              onClick={ring.key === 'help' ? helpAll : undefined}
            />
          ))}
        </div>
        {/* Сколько соратников ждут помощи — число приезжает с сервером
            (guild.helpRequests), без него кольцо тапали вслепую. */}
        {Number(guild?.helpRequests) > 0 && (
          <p className="alrd__help-waiting">{t('alliance.overview.helpWaiting', { n: guild.helpRequests })}</p>
        )}
        {helpMsg && <p className="alrd__notice">{helpMsg}</p>}
      </div>

      {/* 5. Казна: пять ресурсов (нули — штатное состояние) + DONATE. */}
      <div className="alrd__card">
        <Diamond />
        <CardTitle>{t('alliance.overview.treasury')}</CardTitle>
        <div className="alrd__treas-row">
          {TREASURY_RES.map((res) => (
            <div key={res} className={`alrd__treas-item${isFull(res) ? ' is-full' : ''}`}>
              <ResourceIcon type={res} />
              <b>{fmt(Math.floor(guild?.treasury?.[res] || 0))}</b>
            </div>
          ))}
        </div>
        {anyFull && <p className="alrd__treas-full">{t('alliance.overview.treasuryFull')}</p>}
        <button type="button" className="alrd__donate" onClick={() => setDonateOpen(true)}>
          {t('alliance.overview.donate')}
        </button>
      </div>

      {/* 6. Нижний ряд: задания и события закрыты до готовности разделов
          («Скоро», без фальшивых бейджей), настройки — рабочий экран. */}
      <div className="alrd__footer">
        <Diamond />
        <div className="alrd__foot-item is-disabled" aria-disabled="true">
          <img src={allianceIcon('alliance-tasks')} alt="" aria-hidden />
          <span>{t('alliance.overview.quests')}</span>
          <em className="alrd__soon">{t('common.soon')}</em>
        </div>
        <div className="alrd__foot-item is-disabled" aria-disabled="true">
          <img src={allianceIcon('notification')} alt="" aria-hidden />
          <span>{t('hub.events')}</span>
          <em className="alrd__soon">{t('common.soon')}</em>
        </div>
        <button type="button" className="alrd__foot-item alrd__foot-item--btn" onClick={() => onTab?.('settings')}>
          <img src={allianceIcon('management')} alt="" aria-hidden />
          <span>{t('alliance.sections.settings')}</span>
        </button>
      </div>

      {/* ── Живые механики прежнего обзора (их редизайн — следующие этапы) ── */}

      <RivalryStrip rivalry={guild?.rivalry} t={t} />

      {/* Недельная шкала активности и три сундука: забирают офицеры и
          Магистр, сундук падает в общие сундуки альянса. */}
      <div className="alrd__card">
        <Diamond />
        <CardTitle>
          {t('alliance.overview.weekActivity')} <span className="alrd__count">{stars} / {target}</span>
        </CardTitle>
        <div
          className="alrd__week-bar"
          role="progressbar"
          aria-valuenow={stars}
          aria-valuemin={0}
          aria-valuemax={target}
        >
          <i style={{ width: `${weekPct}%` }} />
        </div>
        <div className="alrd__chests">
          {chests.map((chest) => {
            const ready = chest.reached && !chest.claimed && canManage;
            return (
              <button
                key={chest.id}
                type="button"
                // Свечение «готов» — только у тех, кто может забрать: рядовой
                // тыкал в яркий сундук и получал молчаливый disabled.
                className={`al-ov__chest${chest.claimed ? ' is-claimed' : ''}${ready ? ' is-ready' : ''}`}
                disabled={!ready || Boolean(busy)}
                onClick={() => claimChest(chest.id)}
              >
                <img src={allianceIcon('weekly-chest')} alt="" className="al-ov__chest-img" aria-hidden />
                <span className="al-ov__chest-need">{chest.need}</span>
                {chest.claimed && <span className="al-ov__chest-mark" aria-hidden>✓</span>}
              </button>
            );
          })}
        </div>
        {!canManage && chests.some((c) => c.reached && !c.claimed) && (
          <p className="alrd__chests-hint">{t('alliance.overview.chestsOfficerOnly')}</p>
        )}
        {chestMsg && <p className="alrd__notice">{chestMsg}</p>}
      </div>

      {/* Объявление: текст — кнопка редактирования для офицеров и Магистра. */}
      <div className="alrd__card">
        <Diamond />
        <CardTitle>{t('alliance.overview.announcement')}</CardTitle>
        <div className="alrd__announce">
          {editAnnounce ? (
            <div className="alrd__announce-edit">
              <textarea
                className="alrd__announce-input"
                value={draft}
                maxLength={240}
                rows={2}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t('alliance.overview.announcementPlaceholder')}
              />
              <span className="alrd__announce-actions">
                <button type="button" onClick={() => { setEditAnnounce(false); setDraft(guild?.announcement?.text || ''); }}>{t('common.cancel')}</button>
                <button type="button" disabled={busy === 'announce'} onClick={saveAnnouncement}>{t('common.save')}</button>
              </span>
            </div>
          ) : (
            <button
              type="button"
              className="al-ov__announce-text"
              disabled={!canManage}
              onClick={() => canManage && setEditAnnounce(true)}
            >
              {guild?.announcement?.text || t('alliance.overview.announcementEmpty')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
