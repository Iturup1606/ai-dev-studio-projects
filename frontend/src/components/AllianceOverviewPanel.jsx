import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import NavIcon from './NavIcon';
import { allianceIcon } from '../utils/allianceAssetsV3';
import AllianceDonateSheet from './AllianceDonateSheet';
import { ALLIANCE_LAYOUT, box } from './allianceLayoutV3';
import { useStageBox } from './useStageEditor';
import './AllianceStage.css';
import './AllianceOverviewPanel.css';

/**
 * «Обзор» альянса — точная раскладка по фону alliance-overview-bg (1.9.25).
 *
 * Порядок и места блоков заданы самим фоном: четыре карточки показателей →
 * «Сегодня» на три колонки → недельная шкала с тремя сундуками → казна на
 * четыре ресурса → объявление → две кнопки. Координаты сняты с фона и лежат
 * в allianceLayout.js, поэтому содержимое попадает в нарисованные рамки.
 *
 * Чего здесь СОЗНАТЕЛЬНО нет (прямое требование пакета): рейтинга славы и
 * таблиц лидеров — рейтинг живёт в общей вкладке рейтингов игры.
 */

// Иконки строго по карте пакета (CLAUDE-ASSET-PLACEMENT-PROMPT-RU.md):
// слава → glory, мощь → power, участники → members-count, уровень →
// alliance-level. Подбирать «по смыслу» пакет прямо запрещает.
const STAT_CARDS = [
  { key: 'glory', icon: 'glory' },
  { key: 'power', icon: 'power' },
  { key: 'members', icon: 'members-count' },
  { key: 'level', icon: 'alliance-level' },
];

const TODAY_ROWS = [
  { key: 'arena', icon: 'arena' },
  { key: 'boss', icon: 'world-boss' },
  { key: 'help', icon: 'alliance-help' },
];

const TREASURY_RES = ['gold', 'wood', 'stone', 'iron'];

/** Шаг вклада алмазами: премиум вносится порциями, а не «всё сразу». */
const CRYSTAL_DONATE_STEP = 100;


/** Место альянса, разрыв до следующего, общая цель и вклад участников. */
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


export default function AllianceOverviewPanel({
  userId,
  guild,
  resources,
  canManage = false,
  onUpdate,
  onUserUpdate,
  onOpenQuests,
}) {
  const { t } = useI18n();
  const L = ALLIANCE_LAYOUT.OVERVIEW;
  // Каждый блок раздела двигается отдельно в режиме правки (1.9.27).
  const { at, tab } = useStageBox();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [editAnnounce, setEditAnnounce] = useState(false);
  // Вклад в казну открывается отдельным листом (1.9.34): кнопка «внести всё»
  // забирала у игрока весь запас без спроса.
  const [donateOpen, setDonateOpen] = useState(false);
  const [draft, setDraft] = useState(guild?.announcement?.text || '');

  const activity = guild?.activity || {};
  const chests = activity.chests || [];
  const stars = activity.totalStars || 0;
  const target = activity.target || 1;
  const pct = Math.max(0, Math.min(100, Math.round((stars / target) * 100)));
  const today = guild?.today || {};

  const statValue = {
    // Слава альянса — сумма славы участников (1.9.32), а не опыт уровня:
    // именно она сортирует таблицу альянсов в рейтинге.
    glory: fmt(guild?.glory || 0),
    power: fmt(guild?.totalPower || 0),
    members: `${guild?.memberCount || 0} / ${guild?.maxMembers || 0}`,
    level: String(guild?.level || 1),
  };

  async function claimChest(tierId) {
    if (busy) return;
    setBusy(tierId);
    setError('');
    try {
      const data = await api('/api/alliance/activity/claim', { userId, tierId });
      if (data.alliance) onUpdate?.(data.alliance);
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setBusy('');
    }
  }

  /**
   * «Помощь» соратникам — ячейка блока «Сегодня» сама кнопка (переехала из
   * «Развития»: там под неё нет нарисованной рамки, а здесь она по пакету).
   */
  async function helpAll() {
    if (busy) return;
    setBusy('help');
    setError('');
    try {
      const data = await api('/api/alliance/help/click', { userId });
      if (data.alliance) onUpdate?.(data.alliance);
      if (data.user) onUserUpdate?.(data.user);
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setBusy('');
    }
  }

  /**
   * «Внести ресурсы» — отправляет в казну ВСЁ, что есть у игрока (решение
   * владельца: одна кнопка вместо формы с четырьмя полями).
   *
   * Алмазы кнопка НЕ трогает: премиум-валюту нельзя списывать одним нажатием
   * «внести всё». Для них отдельная кнопка с подтверждением — см. donateCrystals.
   *
   * Сколько реально зачислится, решает сервер: у казны есть вместимость от
   * уровня Сокровищницы, лишнее он отсекает и возвращает принятые суммы —
   * клиент ничего не считает сам, иначе цифры разъехались бы.
   */
  async function donateAll() {
    if (busy) return;
    setBusy('donate');
    setError('');
    try {
      const payload = { userId };
      for (const res of TREASURY_RES) payload[res] = Math.floor(resources?.[res] || 0);
      const data = await api('/api/alliance/treasury/donate', payload);
      if (data.alliance) onUpdate?.(data.alliance);
      if (data.user) onUserUpdate?.(data.user);
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setBusy('');
    }
  }

  /**
   * Вклад алмазами (1.9.32): улучшения зданий и сильные технологии стоят
   * алмазов, и кто-то должен их внести. Фиксированный шаг и подтверждение —
   * премиум-валюта не должна утекать случайным нажатием.
   */
  async function donateCrystals() {
    if (busy) return;
    const have = Math.floor(resources?.crystals || 0);
    const amount = Math.min(CRYSTAL_DONATE_STEP, have);
    if (!amount) {
      setError(t('alliance.overview.noCrystals'));
      return;
    }
    if (!window.confirm(t('alliance.overview.donateCrystalsConfirm', { n: amount }))) return;
    setBusy('crystals');
    setError('');
    try {
      const data = await api('/api/alliance/treasury/donate', { userId, crystals: amount });
      if (data.alliance) onUpdate?.(data.alliance);
      if (data.user) onUserUpdate?.(data.user);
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
    <>
      {error && <p className="al-ov__error">{error}</p>}
      {/* 1.9.40: витрина соперничества. Раньше, чтобы узнать своё место, надо
          было целенаправленно идти в рейтинг, а узнав — не понять, сколько до
          следующей строчки. Разрыв в славе и вклад участников — самый дешёвый
          способ включить соревнование, которое держит игроков дольше любых
          одиночных систем. */}
      <RivalryStrip rivalry={guild?.rivalry} t={t} />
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

      {STAT_CARDS.map((card, i) => (
        <div
          key={card.key}
          className={`al-stage__box al-ov__stat al-ov__stat--${card.key}`}
          data-edit-key={`${tab}.stat${i}`}
          style={at(`stat${i}`, { left: L.stats.cols[i][0], top: L.stats.top, width: L.stats.cols[i][1], height: L.stats.height })}
        >
          {/* Каждый элемент правится отдельно (1.9.34): иконка — размером,
              подпись и число — кеглем. */}
          <NavIcon src={allianceIcon(card.icon)} alt="" className="al-ov__stat-icon" data-edit-key={`${tab}.stat${i}.icon`} data-edit-inline="" style={at(`stat${i}.icon`, undefined)} />
          <span className="al-ov__stat-label" data-edit-key={`${tab}.stat${i}.label`} data-edit-text="" style={at(`stat${i}.label`, undefined)}>{t(`alliance.overview.${card.key}`)}</span>
          <b className="al-ov__stat-value" data-edit-key={`${tab}.stat${i}.value`} data-edit-text="" style={at(`stat${i}.value`, undefined)}>{statValue[card.key]}</b>
        </div>
      ))}

      <div className="al-stage__box al-ov__title" data-edit-key={`${tab}.todayTitle`} style={at('todayTitle', L.todayTitle)}>{t('alliance.overview.today')}</div>
      {TODAY_ROWS.map((row, i) => {
        const cell = today[row.key] || { used: 0, max: 0 };
        const cellStyle = at(`today${i}`, { left: L.today.cols[i][0], top: L.today.top, width: L.today.cols[i][1], height: L.today.height });
        const inner = (
          <>
            <NavIcon src={allianceIcon(row.icon)} alt="" className="al-ov__today-icon" data-edit-key={`${tab}.today${i}.icon`} data-edit-inline="" style={at(`today${i}.icon`, undefined)} />
            <span className="al-ov__today-label" data-edit-key={`${tab}.today${i}.label`} data-edit-text="" style={at(`today${i}.label`, undefined)}>{t(`alliance.overview.today_${row.key}`)}</span>
            <b className="al-ov__today-value" data-edit-key={`${tab}.today${i}.value`} data-edit-text="" style={at(`today${i}.value`, undefined)}>{cell.used} / {cell.max}</b>
          </>
        );
        // «Помощь» — не просто счётчик, а кнопка: нажатие помогает всем,
        // кто ждёт (механика переехала сюда из «Развития»).
        if (row.key === 'help') {
          return (
            <button
              key={row.key}
              type="button"
              className={`al-stage__box al-stage__hit al-ov__today-item al-ov__today-item--btn al-ov__today-item--${row.key}`}
              data-edit-key={`${tab}.today${i}`}
              style={cellStyle}
              disabled={Boolean(busy)}
              onClick={helpAll}
            >
              {inner}
            </button>
          );
        }
        return (
          <div
            key={row.key}
            className={`al-stage__box al-ov__today-item al-ov__today-item--${row.key}`}
            data-edit-key={`${tab}.today${i}`}
            style={cellStyle}
          >
            {inner}
          </div>
        );
      })}

      <div className="al-stage__box al-ov__title" data-edit-key={`${tab}.weekTitle`} style={at('weekTitle', L.weekTitle)}>
        {t('alliance.overview.weekActivity')} <span className="al-ov__count">{stars} / {target}</span>
      </div>
      <div
        className="al-stage__box al-ov__bar"
        data-edit-key={`${tab}.weekBar`}
        style={at('weekBar', L.weekBar)}
        role="progressbar"
        aria-valuenow={stars}
        aria-valuemin={0}
        aria-valuemax={target}
      >
        <i style={{ width: `${pct}%` }} />
      </div>
      {chests.map((chest, i) => {
        // Забрать может только офицер или Магистр — сундук падает в общие
        // сундуки альянса, откуда его берёт каждый участник сам.
        const ready = chest.reached && !chest.claimed && canManage;
        const col = L.chests.cols[i] || L.chests.cols[L.chests.cols.length - 1];
        return (
          <button
            key={chest.id}
            type="button"
            className={`al-stage__box al-stage__hit al-ov__chest${chest.claimed ? ' is-claimed' : ''}${chest.reached ? ' is-ready' : ''}`}
            data-edit-key={`${tab}.chest${i}`}
            style={at(`chest${i}`, { left: col[0], top: L.chests.top, width: col[1], height: L.chests.height })}
            disabled={!ready || Boolean(busy)}
            onClick={() => claimChest(chest.id)}
          >
            {/* Три порога 60/120/180 — один и тот же сундук, состояние задаёт CSS. */}
            <NavIcon src={allianceIcon('weekly-chest')} alt="" className="al-ov__chest-img" />
            <span className="al-ov__chest-need">{chest.need}</span>
            {chest.claimed && <span className="al-ov__chest-mark" aria-hidden>✓</span>}
          </button>
        );
      })}

      <div className="al-stage__box al-ov__title" data-edit-key={`${tab}.treasuryTitle`} style={at('treasuryTitle', L.treasuryTitle)}>{t('alliance.overview.treasury')}</div>
      {/* Алмазы казны — маленькой кнопкой в заголовке блока: вкладывает
          фиксированную порцию, чтобы было чем платить за улучшения. */}
      <button
        type="button"
        className="al-stage__box al-stage__hit al-ov__crystals"
        style={at('treasuryCrystals', { left: 74, top: L.treasuryTitle.top, width: 22, height: L.treasuryTitle.height })}
        disabled={busy === 'crystals'}
        onClick={donateCrystals}
      >
        <ResourceIcon type="crystals" size="xs" />
        {fmt(guild?.treasury?.crystals || 0)}
        <em>+{CRYSTAL_DONATE_STEP}</em>
      </button>
      {TREASURY_RES.map((res, i) => (
        <span
          key={res}
          className="al-stage__box al-ov__treasury-item"
          data-edit-key={`${tab}.treas${i}`}
          style={at(`treas${i}`, { left: L.treasury.cols[i][0], top: L.treasury.top, width: L.treasury.cols[i][1], height: L.treasury.height })}
        >
          <ResourceIcon type={res} size="sm" />
          <span data-edit-key={`${tab}.treas${i}.value`} data-edit-text="" style={at(`treas${i}.value`, undefined)}>
            {fmt(guild?.treasury?.[res] || 0)}
          </span>
        </span>
      ))}

      <div className="al-stage__box al-ov__title" data-edit-key={`${tab}.announceTitle`} style={at('announceTitle', L.announceTitle)}>
        <NavIcon src={allianceIcon('announcement')} alt="" className="al-ov__title-icon" />
        {t('alliance.overview.announcement')}
      </div>
      <div className="al-stage__box al-ov__announce" data-edit-key={`${tab}.announce`} style={at('announce', L.announce)}>
        {editAnnounce ? (
          <div className="al-ov__announce-edit">
            <textarea
              className="al-ov__announce-input"
              value={draft}
              maxLength={240}
              rows={2}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t('alliance.overview.announcementPlaceholder')}
            />
            <span className="al-ov__announce-actions">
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

      <button
        type="button"
        className="al-stage__box al-stage__hit al-stage__cta al-ov__action"
        data-edit-key={`${tab}.btnDonate`}
        style={at('btnDonate', { left: L.buttons.cols[0][0], top: L.buttons.top, width: L.buttons.cols[0][1], height: L.buttons.height })}
        disabled={busy === 'donate'}
        onClick={() => setDonateOpen(true)}
      >
        <NavIcon src={allianceIcon('weekly-chest')} alt="" className="al-ov__action-icon" />
        {t('alliance.overview.donate')}
      </button>
      <button
        type="button"
        className="al-stage__box al-stage__hit al-stage__cta al-ov__action"
        data-edit-key={`${tab}.btnQuests`}
        style={at('btnQuests', { left: L.buttons.cols[1][0], top: L.buttons.top, width: L.buttons.cols[1][1], height: L.buttons.height })}
        onClick={onOpenQuests}
        disabled
        aria-disabled="true"
      >
        {/* Задания альянса закрыты до готовности раздела (решение владельца). */}
        <NavIcon src={allianceIcon('alliance-tasks')} alt="" className="al-ov__action-icon" />
        {t('alliance.overview.quests')}
        <em className="al-ov__soon">{t('common.soon')}</em>
      </button>
    </>
  );
}
