import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import ResourceIcon from '../components/ResourceIcon';
import ResourceRewardLine from '../components/ResourceRewardLine';
import ReturningQuestsPanel from '../components/ReturningQuestsPanel';
import { fmt } from '../utils/gameFormat';
import { assetUrl } from '../utils/imageAssets';
import { liveWindow, windowCrossed } from '../utils/windowClock';
import './EventsTab.css';

// ── Ассеты пакета events-ui-pack-v1 ──
const EV = (name) => assetUrl(`/images/events/icons/${name}.webp`);
const EVENTS_BG = assetUrl('/images/events/events-hall.webp');
const FILTER_ICON = { active: EV('icon-active'), daily: EV('icon-daily-orders'), calendar: EV('icon-calendar') };
const CHEST_ICON = { bronze: EV('chest-bronze'), silver: EV('chest-silver'), gold: EV('chest-gold') };
const WORLD_BOSS_EMBLEM = EV('icon-world-boss');

const FILTERS = ['active', 'daily', 'calendar'];

// Сгенерированные иконки ежедневок (1.5.8) по id квеста; фолбэк — emoji q.icon.
const QUEST_ICON = {
  battles3: 'sword', pveWin1: 'monster', summon1: 'star', craft1: 'anvil',
  chest1: 'chest', collect1: 'pickaxe', levelup2: 'levelup',
};

const QUEST_DESTINATIONS = {
  battles: ['battle', null],
  pveWins: ['battle', null],
  summons: ['castle', 'altar'],
  crafts: ['forge', null],
  chestsOpened: ['chest', null],
  territoryCollects: ['mines', null],
  heroLevelUps: ['heroes', null],
};

/** ч:мм:сс — окно мирового босса длится час, до следующего бывает больше. */
function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Карточка мирового босса — ПЕРЕХОД, а не копия механики (требование пакета). */
function WorldBossCard({ state, receivedAt = 0, onGo, t }) {
  if (!state?.window) return null;
  const { boss, personal, milestones } = state;
  // Живой остаток: вычитаем время, прошедшее с ответа сервера, иначе секундный
  // тик перерисовывает одно и то же число и таймер «стоит».
  const win = liveWindow(state.window, receivedAt);
  const bossName = boss?.nameKey ? t(boss.nameKey) : boss?.name;
  // Следующая награда = ближайший НЕвзятый порог: сначала недостигнутый, а если
  // все достигнуты — тот, что уже открыт, но ещё не забран. Иначе у активного
  // игрока блок исчезал ровно тогда, когда награда его и ждёт.
  const next = (milestones || []).find((m) => !m.reached)
    || (milestones || []).find((m) => m.reached && !m.claimed)
    || null;
  const progressPct = Number.isFinite(state.progressPct) ? state.progressPct : 0;

  return (
    <section className="ev-card ev-boss" aria-label={t('events.worldBoss')}>
      <header className="ev-card__head">
        <img className="ev-card__emblem" src={WORLD_BOSS_EMBLEM} alt="" aria-hidden />
        <h3 className="ev-card__title">{t('events.worldBoss')}</h3>
      </header>

      {/* Арт текущего босса подставляется в пустой круг фона */}
      <div className="ev-boss__ring">
        {boss?.art && <img className="ev-boss__art" src={assetUrl(boss.art)} alt={bossName} />}
      </div>
      <p className="ev-boss__name">{bossName}</p>

      <div className="ev-boss__stats">
        <span className="ev-boss__stat">
          <small>{win.active ? t('events.timeLeft') : t('events.startsIn')}</small>
          <b className="ev-boss__timer">{clock(win.active ? win.msLeft : win.msUntilNext)}</b>
        </span>
        <span className="ev-boss__stat">
          <small>{t('events.yourDamage')}</small>
          <b>{fmt(personal?.damage || 0)}</b>
        </span>
        <span className="ev-boss__stat">
          <small>{t('events.rank')}</small>
          <b>{personal?.rank ? `#${personal.rank}` : '—'}</b>
        </span>
      </div>

      <div className="ev-boss__bar" aria-hidden>
        <div className="ev-boss__bar-fill" style={{ width: `${Math.min(100, progressPct)}%` }} />
      </div>
      <div className="ev-boss__marks" aria-hidden>
        {[25, 50, 75, 100].map((p) => <span key={p}>{p}%</span>)}
      </div>

      {next && (
        <>
          <p className="ev-boss__next-title">{t('events.nextReward')}</p>
          <div className="ev-boss__next">
            {next.gold > 0 && <span className="ev-loot"><ResourceIcon type="gold" size="sm" />{fmt(next.gold)}</span>}
            {next.crystals > 0 && <span className="ev-loot"><ResourceIcon type="crystals" size="sm" />{next.crystals}</span>}
            {next.summonCards > 0 && <span className="ev-loot"><ResourceIcon type="summonCards" size="sm" />{next.summonCards}</span>}
            {next.shards > 0 && <span className="ev-loot ev-loot--shard">🩸 {next.shards}</span>}
          </div>
        </>
      )}

      <button type="button" className="ev-cta" onClick={onGo}>{t('events.go')}</button>
    </section>
  );
}

/** Шкала дневной активности: три сундука за суммарную активность. */
function ActivityLadder({ activity, onClaim, busy, t }) {
  if (!activity) return null;
  const pct = Math.min(100, Math.round((activity.points / activity.max) * 100));
  return (
    <section className="ev-card ev-activity" aria-label={t('events.activityTitle')}>
      <h3 className="ev-card__title">{t('events.activityTitle')}</h3>
      <p className="ev-activity__points">{activity.points}/{activity.max}</p>
      <div className="ev-activity__bar" aria-hidden>
        <div className="ev-activity__fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="ev-activity__chests">
        {activity.milestones.map((m) => (
          <button
            key={m.points}
            type="button"
            className={`ev-chest ${m.reached ? 'is-ready' : ''} ${m.claimed ? 'is-claimed' : ''}`}
            disabled={!m.reached || m.claimed || busy === m.points}
            onClick={() => onClaim(m.points)}
            aria-label={`${m.points} — ${m.claimed ? t('common.claimed') : t('common.claim')}`}
          >
            <img src={CHEST_ICON[m.chest]} alt="" aria-hidden />
            <span className="ev-chest__pts">{m.points}</span>
            <span className="ev-chest__state">{m.claimed ? '✓' : m.reached ? t('common.claim') : '🔒'}</span>
          </button>
        ))}
      </div>
      <p className="ev-activity__hint">{t('events.activityHint', { n: activity.pointsPerQuest })}</p>
    </section>
  );
}


/**
 * Серия входов (1.9.40). Раньше счётчик ходил по кругу 1…7 и длинная серия
 * ничего не значила — показывать было нечего. Теперь игрок видит, сколько дней
 * держит серию, какой множитель заработал и сколько осталось до вехи; это и
 * есть то, ради чего он возвращается завтра.
 */
function StreakBar({ streak, t }) {
  if (!streak || !streak.streak) return null;
  const next = streak.nextMilestone;
  return (
    <div className="streak-bar">
      <span className="streak-bar__flame" aria-hidden>🔥</span>
      <span className="streak-bar__days">{t('quests.streakDays', { n: streak.streak })}</span>
      {streak.multiplier > 1 && (
        <span className="streak-bar__mult">×{streak.multiplier.toFixed(2)}</span>
      )}
      {next && (
        <span className="streak-bar__next">{t('quests.streakNext', { n: next.daysLeft })}</span>
      )}
      {streak.best > streak.streak && (
        <span className="streak-bar__best">{t('quests.streakBest', { n: streak.best })}</span>
      )}
    </div>
  );
}

/** Недельные цели — повод зайти в среду, а не только в понедельник. */
function WeeklyGoals({ state, userId, onUserUpdate, t }) {
  const [busyId, setBusyId] = useState(null);
  const [err, setErr] = useState('');
  if (!state || !Array.isArray(state.goals) || !state.goals.length) return null;

  async function claim(goalId) {
    if (busyId) return;
    setBusyId(goalId);
    setErr('');
    try {
      const data = await api('/api/quests/weekly/claim', { userId, goalId });
      if (data?.user) onUserUpdate?.(data.user);
    } catch (e) {
      setErr(e?.message || t('quests.weeklyError'));
    }
    setBusyId(null);
  }

  return (
    <div className="weekly-goals">
      <p className="weekly-goals__head">
        {t('quests.weeklyTitle')}
        {state.readyCount > 0 && <em className="weekly-goals__ready">+{state.readyCount}</em>}
      </p>
      {err && <p className="weekly-goals__err">{err}</p>}
      <div className="quest-list">
        {state.goals.map((g) => (
          <div key={g.id} className={`quest-card ${g.claimed ? 'quest-done' : ''} ${g.complete && !g.claimed ? 'quest-claimable' : ''}`}>
            <span className="quest-icon" aria-hidden>{g.icon}</span>
            <div className="quest-info">
              <p className="quest-title">{t(`quests.weekly.${g.metric}`, { n: g.target })}</p>
              <div className="quest-progress">
                <div className="quest-progress__track">
                  <div className="quest-progress__fill" style={{ width: `${Math.min(100, Math.round((g.progress / g.target) * 100))}%` }} />
                </div>
                <span className="quest-progress__text">{g.progress}/{g.target}</span>
              </div>
              <p className="quest-reward">
                {t('common.reward')}: <ResourceRewardLine reward={g.reward} fmt={fmt} iconSize="sm" />
              </p>
            </div>
            <button
              type="button"
              className={`btn-tiny ${g.complete && !g.claimed ? 'btn-gold' : ''}`}
              disabled={!g.complete || g.claimed || busyId === g.id}
              onClick={() => claim(g.id)}
            >
              {g.claimed ? t('common.claimed') : t('common.claim')}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}


export default function EventsTab({
  quests = [], onClaim, claimingId, onNavigate, returningCampaign, returningClaimingId, onReturningClaim,
  userId, dailyActivity, onUserUpdate, user,
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState('active');
  const [boss, setBoss] = useState(null);
  const [activity, setActivity] = useState(dailyActivity || null);
  const [activityBusy, setActivityBusy] = useState(null);
  const [error, setError] = useState('');
  const [, setTick] = useState(0);
  // Метка получения состояния босса: сервер отдаёт остаток окна НА НЕЁ.
  const [bossAt, setBossAt] = useState(0);

  useEffect(() => { setActivity(dailyActivity || null); }, [dailyActivity]);

  const loadBoss = useCallback(() => {
    if (!userId) return Promise.resolve();
    return api(`/api/world-boss/state/${userId}`, null, { method: 'GET' })
      .then((d) => { setBoss(d); setBossAt(Date.now()); })
      .catch(() => { /* событие может быть закрыто — карточки просто не будет */ });
  }, [userId]);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    api(`/api/world-boss/state/${userId}`, null, { method: 'GET' })
      .then((d) => { if (active) { setBoss(d); setBossAt(Date.now()); } })
      .catch(() => { /* событие может быть закрыто — карточки просто не будет */ });
    return () => { active = false; };
  }, [userId]);

  // Тик перерисовывает ЖИВОЙ остаток (liveWindow), а не константу из ответа:
  // раньше секундный интервал рисовал одно и то же число, и таймер стоял до
  // перезахода на вкладку. Когда отсчёт добежал до нуля — окно открылось или
  // закрылось, состояние перезапрашиваем.
  useEffect(() => {
    if (!boss) return undefined;
    const id = setInterval(() => {
      setTick((n) => n + 1);
      if (windowCrossed(boss.window, bossAt)) loadBoss();
    }, 1000);
    return () => clearInterval(id);
  }, [boss, bossAt, loadBoss]);

  const claimActivity = useCallback(async (milestone) => {
    if (activityBusy) return;
    setActivityBusy(milestone);
    setError('');
    try {
      const data = await api('/api/quests/activity/claim', { userId, milestone });
      setActivity(data.activity);
      if (data.user) onUserUpdate?.(data.user);
    } catch (e) {
      setError(e.message);
    } finally {
      setActivityBusy(null);
    }
  }, [activityBusy, userId, onUserUpdate]);

  // Выполненные задания уезжают вниз (требование пакета).
  const sortedQuests = useMemo(() => [...quests].sort((a, b) => {
    const done = (q) => (q.claimed ? 2 : q.claimable ? 0 : 1);
    return done(a) - done(b);
  }), [quests]);

  const bossWindows = boss?.window?.windowsUtc || null;
  const questsDone = quests.filter((q) => q.claimed).length;

  return (
    <div className="tab-content events-tab ev-tab">
      <div className="ev-stage" style={{ backgroundImage: `url(${EVENTS_BG})` }}>
        <h2 className="ev-title">{t('events.title')}</h2>

        <nav className="ev-filters" role="tablist" aria-label={t('events.title')}>
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              className={`ev-filter ${filter === f ? 'is-active' : ''}`}
              onClick={() => setFilter(f)}
            >
              <img src={FILTER_ICON[f]} alt="" aria-hidden />
              <span>{t(`events.filter.${f}`)}</span>
            </button>
          ))}
        </nav>

        {error && <p className="ev-error">{error}</p>}

        <div className="ev-scroll">
          {filter === 'active' && (
            <>
              <WorldBossCard state={boss} receivedAt={bossAt} onGo={() => onNavigate?.('worldBoss', null)} t={t} />
              {!boss && <p className="ev-empty">{t('events.noActive')}</p>}
              <ReturningQuestsPanel campaign={returningCampaign} claimingId={returningClaimingId} onClaim={onReturningClaim} />

              {/* Две плитки-ярлыка внизу, как в макете пакета: сразу видно,
                  сколько заданий сделано и когда следующее событие. */}
              <div className="ev-tiles">
                <button type="button" className="ev-tile" onClick={() => setFilter('daily')}>
                  <img src={FILTER_ICON.daily} alt="" aria-hidden />
                  <span className="ev-tile__title">{t('events.filter.daily')}</span>
                  <span className="ev-tile__val">{questsDone}/{quests.length}</span>
                  <span className="ev-tile__sub">{t('events.activityTitle')}: {activity?.points ?? 0}/{activity?.max ?? 100}</span>
                </button>
                <button type="button" className="ev-tile" onClick={() => setFilter('calendar')}>
                  <img src={FILTER_ICON.calendar} alt="" aria-hidden />
                  <span className="ev-tile__title">{t('events.calendarTitle')}</span>
                  <span className="ev-tile__val">
                    {boss?.window ? clock(boss.window.active ? boss.window.msLeft : boss.window.msUntilNext) : '—'}
                  </span>
                  <span className="ev-tile__sub">{t('events.nextEvent')}</span>
                </button>
              </div>
            </>
          )}

          {filter === 'daily' && (
            <>
              <StreakBar streak={user?.dailyStreak} t={t} />
              <WeeklyGoals
                state={user?.weeklyGoals}
                userId={userId}
                onUserUpdate={onUserUpdate}
                t={t}
              />
              <ActivityLadder activity={activity} onClaim={claimActivity} busy={activityBusy} t={t} />
              <div className="quest-list">
                {sortedQuests.map((q) => (
                  <div
                    key={q.id}
                    className={`quest-card ${q.claimed ? 'quest-done' : ''} ${q.claimable ? 'quest-claimable' : ''}`}
                  >
                    <span className="quest-icon" aria-hidden>
                      {QUEST_ICON[q.id]
                        ? <img src={assetUrl(`/images/ui/misc/icon-${QUEST_ICON[q.id]}.webp`)} alt="" className="quest-iconimg" />
                        : q.icon}
                    </span>
                    <div className="quest-info">
                      <p className="quest-title">{t(`quests.${q.metric}`)}</p>
                      <div className="quest-progress">
                        <div className="quest-progress__track">
                          <div
                            className="quest-progress__fill"
                            style={{ width: `${Math.min(100, Math.round((q.progress / q.target) * 100))}%` }}
                          />
                        </div>
                        <span className="quest-progress__text">{q.progress}/{q.target}</span>
                      </div>
                      <p className="quest-reward">
                        {t('common.reward')}:{' '}
                        <ResourceRewardLine reward={q.reward} fmt={fmt} iconSize="sm" />
                      </p>
                    </div>
                    {q.claimable || q.claimed ? (
                      <button
                        type="button"
                        className={`btn-tiny ${q.claimable ? 'btn-gold' : ''}`}
                        disabled={q.claimed || claimingId === q.id}
                        onClick={() => onClaim(q.id)}
                      >
                        {q.claimed ? t('common.claimed') : t('common.claim')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn-tiny"
                        onClick={() => {
                          const [tab, subView] = QUEST_DESTINATIONS[q.metric] || ['home', null];
                          onNavigate?.(tab, subView);
                        }}
                      >
                        {t('common.go')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {filter === 'calendar' && (
            <section className="ev-card ev-calendar" aria-label={t('events.filter.calendar')}>
              <h3 className="ev-card__title">{t('events.calendarTitle')}</h3>
              {/* Окна мирового босса — из его же состояния, а не из константы в коде */}
              <div className="ev-cal-row">
                <span className="ev-cal-row__label">{t('events.bossWindows')}</span>
                <span className="ev-cal-row__val">
                  {(bossWindows || [6, 12, 18]).map((h) => `${String(h).padStart(2, '0')}:00`).join(' · ')} UTC
                </span>
              </div>
              <div className="ev-cal-row">
                <span className="ev-cal-row__label">{t('events.dailyReset')}</span>
                <span className="ev-cal-row__val">00:00 UTC</span>
              </div>
              <div className="ev-cal-row">
                <span className="ev-cal-row__label">{t('events.loginReward')}</span>
                <span className="ev-cal-row__val">{t('events.loginRewardHint')}</span>
              </div>

              <div className="ev-cal-week">
                {Array.from({ length: 7 }, (_, i) => {
                  const d = new Date();
                  d.setDate(d.getDate() + i);
                  return (
                    <div key={i} className={`ev-cal-day ${i === 0 ? 'is-today' : ''}`}>
                      <span className="ev-cal-day__num">{d.getDate()}</span>
                      <span className="ev-cal-day__mark" aria-hidden>⚔</span>
                    </div>
                  );
                })}
              </div>
              <p className="ev-activity__hint">{t('events.calendarHint')}</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
