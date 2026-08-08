import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { assetUrl } from '../utils/imageAssets';
import { RES_ICON_PATHS } from '../app/gameUiShared';
import { HEROES_CATALOG, HERO_LOCAL } from '../data/heroesCatalog';
import { liveWindow, windowCrossed } from '../utils/windowClock';
import './WorldBossTab.css';

// Полноэкранный бой — тот же BattleScene, что у гильд-босса и войны.
const WorldBossBattleScene = lazy(() => import('../components/BattleScene'));

const UNLOCK_LORD_LEVEL = 3;
const ICON = (name) => assetUrl(`/images/ui/world-boss/${name}.webp`);
const STAGE_BG = assetUrl('/images/backgrounds/world-boss-bg.webp');
const SHARD_ICON = assetUrl('/images/materials/world_boss_shard.webp');
const CHAMPION_FRAME_ICON = assetUrl('/images/ui/cosmetics/world-boss-champion-frame.webp');

const SECTIONS = ['boss', 'rewards', 'ranking'];
const SECTION_ICON = { boss: 'tab-boss', rewards: 'tab-rewards', ranking: 'tab-ranking' };
const MILESTONE_ICON = { 10: 'milestone-common', 25: 'milestone-rare', 50: 'milestone-epic', 75: 'milestone-epic', 100: 'milestone-legendary' };

/** ч:мм:сс — окно длится час, до следующего бывает больше. */
function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function BattleOverlay({ battle, bossName, onClose, t }) {
  if (!battle?.result) return null;
  // 1.9.83: грейд за эту атаку. Обратная связь события была отложена на конец
  // суток — игрок бил девять раз и не видел, дала ли что-то прокачка.
  // Букву и «сколько до следующей» считает СЕРВЕР, экран только рисует.
  const g = battle.attackGrade;
  const info = (
    <div className="wb-outcome" data-testid="world-boss-outcome">
      <span className="wb-outcome__kicker">{bossName}</span>
      <strong>{t('worldBoss.damageDealt', { n: fmt(battle.damage || 0) })}</strong>
      {g && (
        <span className={`wb-grade wb-grade--${g.grade.toLowerCase()}`}>
          <b className="wb-grade__letter">{g.grade}</b>
          {g.next && (
            <small className="wb-grade__next">
              {t('worldBoss.gradeNext', { grade: g.next.grade, n: fmt(g.next.need) })}
            </small>
          )}
        </span>
      )}
    </div>
  );
  return (
    <Suspense fallback={null}>
      <WorldBossBattleScene
        battleResult={battle.result}
        battleMeta={battle.battleMeta}
        onDone={onClose}
        onBackToArena={onClose}
        backLabel={t('worldBoss.back')}
        extraResultInfo={info}
        /* Каталог героев и арты обязательны: без них BattleScene падал на
           heroesCatalog.find, и вкладка после атаки показывала «Раздел временно
           недоступен» — при этом урон на сервере уже был засчитан. */
        heroesCatalog={HEROES_CATALOG}
        heroAssets={HERO_LOCAL}
        fmt={fmt}
      />
    </Suspense>
  );
}

/**
 * Экран мирового босса по арт-макету: фон-сцена задаёт все рамки (заголовок,
 * рунный круг, плита урона, шкала, плита статистики, медальоны попыток, кнопка
 * и нижние вкладки), а числа, шкала и текст рисуются поверх HTML/CSS — так
 * требует спека пакета. Координаты — доли фона (903×1741), поэтому экран
 * одинаково собирается на любой ширине.
 */
export default function WorldBossTab({ userId, lordLevel = 1, onUserUpdate, onHome, resources = {}, shards = 0 }) {
  const { t } = useI18n();
  const [state, setState] = useState(null);
  const [section, setSection] = useState('boss');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [battle, setBattle] = useState(null);
  const [, setTick] = useState(0);
  // Момент получения состояния: остатки окна сервер отдаёт НА ЭТУ МЕТКУ, от неё
  // и отсчитываем (см. utils/windowClock).
  const [receivedAt, setReceivedAt] = useState(0);

  const locked = lordLevel < UNLOCK_LORD_LEVEL;

  /** Любой свежий ответ обновляет и состояние, и метку — иначе часы «замрут». */
  const applyState = useCallback((data) => {
    setState(data);
    setReceivedAt(Date.now());
  }, []);

  const load = useCallback(async () => {
    if (!userId || locked) return;
    try {
      applyState(await api(`/api/world-boss/state/${userId}`, null, { method: 'GET' }));
    } catch (e) {
      setMsg(normalizeAppError(e, t));
    }
  }, [userId, locked, t, applyState]);

  useEffect(() => { load(); }, [load]);
  // Тик раз в секунду перерисовывает ЖИВОЙ остаток (liveWindow), а не константу
  // из ответа. Состояние переспрашиваем раз в минуту — запас HP общий и меняется
  // от чужих атак — и НЕМЕДЛЕННО, когда отсчёт добежал до нуля: окно открылось
  // или закрылось, и все числа на экране уже другие.
  useEffect(() => {
    const tick = setInterval(() => {
      setTick((n) => n + 1);
      if (windowCrossed(state?.window, receivedAt)) load();
    }, 1000);
    const poll = setInterval(load, 60000);
    return () => { clearInterval(tick); clearInterval(poll); };
  }, [load, state, receivedAt]);

  async function attack() {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      const data = await api('/api/world-boss/attack', { userId });
      setBattle({
        result: data.result, battleMeta: data.battleMeta,
        damage: data.damage, attackGrade: data.attackGrade || null,
      });
      applyState(data.worldBoss);
      if (data.user) onUserUpdate?.(data.user);
    } catch (e) {
      setMsg(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  async function claim(path) {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      const data = await api(path, { userId });
      applyState(data.worldBoss);
      if (data.user) onUserUpdate?.(data.user);
      setMsg(t('worldBoss.claimed'));
    } catch (e) {
      setMsg(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  if (locked || !state) {
    return (
      <div className="tab-content">
        <p className="wb-plain">{locked ? t('worldBoss.locked', { level: UNLOCK_LORD_LEVEL }) : t('common.loading')}</p>
      </div>
    );
  }

  const { boss, personal, milestones, ranking } = state;
  // Окно — ЖИВОЕ: остаток с поправкой на время, прошедшее с ответа сервера.
  const win = liveWindow(state.window, receivedAt);
  // Фолбэк: старый сервер мог не прислать агрегаты — считаем из запаса HP,
  // иначе на экране появлялся NaN.
  const totalDamage = Number.isFinite(state.totalDamage) ? state.totalDamage : Math.max(0, (state.maxHp || 0) - (state.hp || 0));
  const progressPct = Number.isFinite(state.progressPct)
    ? state.progressPct
    : (state.maxHp ? Math.round(((state.maxHp - state.hp) / state.maxHp) * 1000) / 10 : 0);
  const bossName = boss.nameKey ? t(boss.nameKey) : boss.name;
  const canAttack = win.active && win.attacksLeft > 0 && state.hp > 0 && !busy;
  const claimable = milestones.some((m) => m.reached && !m.claimed);
  // Вне окна сервер отдаёт attacksLeft = 0 — но игрок ничего не потратил, ему
  // просто ещё нечего атаковать. Показываем полный запас, иначе три медальона
  // гаснут и экран выглядит так, будто попытки уже сожжены.
  const attemptsLeft = win.active ? win.attacksLeft : win.attacksPerWindow;
  const attempts = Array.from({ length: win.attacksPerWindow }, (_, i) => i < attemptsLeft);

  return (
    <div className="tab-content wb-tab">
      <div className="wb-stage" style={{ backgroundImage: `url(${STAGE_BG})` }}>
        {/* Ресурсы — в четырёх плитах наверху арта: золото, дерево, алмазы и
            осколки мирового босса (событийная валюта). */}
        <div className="wb-res">
          {[
            ['gold', resources.gold],
            ['wood', resources.wood],
            ['crystals', resources.crystals],
            ['shard', shards],
          ].map(([key, value]) => (
            <span key={key} className="wb-res__cell">
              <img src={key === 'shard' ? SHARD_ICON : RES_ICON_PATHS[key]} alt="" />
              <span>{fmt(Number(value) || 0)}</span>
            </span>
          ))}
        </div>

        {/* Кнопка возврата — часть сцены, а не плавающая плашка поверх арта */}
        <button type="button" className="wb-home" onClick={() => onHome?.()} aria-label={t('common.backHome')}>‹</button>

        {/* Заголовок — верхняя плита фона. «Призы» и «Рейтинг» открываются
            отдельными экранами, поэтому в плите стоит имя раздела. */}
        <h2 className="wb-title">{section === 'boss' ? t('worldBoss.title') : t(`worldBoss.tab.${section}`)}</h2>

        {section === 'boss' && (
          <>
            {/* Имя босса — свободная полоса под плитой заголовка, таймер — между
                красными стрелками фона */}
            <p className="wb-head__name">{bossName}</p>
            <p className="wb-head__timer">
              {win.active
                ? t('worldBoss.timeLeft', { time: clock(win.msLeft) })
                : t('worldBoss.windowSoon', { time: clock(win.msUntilNext) })}
            </p>

            {/* Рунный круг: арт босса внутри */}
            <div className="wb-ring">
              <img src={assetUrl(boss.art)} alt={bossName} className="wb-ring__art" />
            </div>

            <div className="wb-total">
              <span className="wb-total__label">{t('worldBoss.totalDamage')}</span>
              <b className="wb-total__value">{fmt(totalDamage)}</b>
            </div>

            <div className="wb-bar" data-testid="world-boss-bar">
              <div className="wb-bar__fill" style={{ width: `${Math.min(100, progressPct)}%` }} />
            </div>
            <div className="wb-bar__marks">
              {[25, 50, 75, 100].map((p) => <span key={p}>{p}%</span>)}
            </div>

            <div className="wb-stats">
              <span className="wb-stat"><small>{t('worldBoss.myDamage')}</small><b>{fmt(personal.damage)}</b></span>
              <span className="wb-stat"><small>{t('worldBoss.bestHit')}</small><b>{fmt(personal.best)}</b></span>
              <span className="wb-stat"><small>{t('worldBoss.myRank')}</small><b>{personal.rank ? `#${personal.rank}` : '—'}</b></span>
            </div>

            {/* Медальоны попыток: сколько атак осталось в текущем окне */}
            <div className="wb-attempts" data-testid="world-boss-attempts">
              {attempts.map((available, i) => (
                <span key={i} className={`wb-attempt ${available ? 'is-ready' : 'is-spent'}`}>
                  <img src={ICON(`attempt-${i + 1}`)} alt="" />
                </span>
              ))}
            </div>
            <p className="wb-attempts__caption">
              {t('worldBoss.attempts', { left: attemptsLeft, max: win.attacksPerWindow })}
            </p>

            <button type="button" className={`wb-attack ${canAttack ? '' : 'is-locked'}`} disabled={!canAttack} onClick={attack}>
              {win.active ? t('worldBoss.attackBtn') : t('worldBoss.waitWindow')}
            </button>
          </>
        )}

        {section === 'rewards' && (
          <div className="wb-panel wb-panel--rewards">
            {/* Пороги считаются от дневной нормы урона по мощи отряда — без этой
                строки проценты в списке выглядят как проценты от HP босса. */}
            <p className="wb-panel__hint">{t('worldBoss.norm', { pct: personal.pct ?? 0 })}</p>
            {milestones.map((m) => (
              <div key={m.pct} className={`wb-milestone ${m.reached ? 'is-reached' : ''} ${m.claimed ? 'is-claimed' : ''}`}>
                <img src={ICON(MILESTONE_ICON[m.pct] || 'milestone-common')} alt="" />
                <div className="wb-milestone__body">
                  <b>{m.pct}%</b>
                  <small className="wb-milestone__loot">
                    {/* Иконки те же, что в верхних плитах и во всей игре: эмодзи
                        на разных устройствах рисуются по-разному и ломали строку. */}
                    {[
                      m.gold ? ['gold', RES_ICON_PATHS.gold, fmt(m.gold)] : null,
                      m.crystals ? ['crystals', RES_ICON_PATHS.crystals, m.crystals] : null,
                      m.summonCards ? ['cards', RES_ICON_PATHS.summonCards, m.summonCards] : null,
                      m.shards ? ['shard', SHARD_ICON, m.shards] : null,
                    ].filter(Boolean).map(([key, icon, value]) => (
                      <span key={key} className="wb-loot">
                        <img src={icon} alt="" />
                        {value}
                      </span>
                    ))}
                    {m.materials && Object.entries(m.materials).map(([r, n]) => (
                      <span key={r} className="wb-loot wb-loot--text">{t(`worldBoss.mat.${r}`, { n })}</span>
                    ))}
                  </small>
                </div>
                <span className="wb-milestone__state">{m.claimed ? '✓' : m.reached ? '●' : '🔒'}</span>
              </div>
            ))}
            <button type="button" className="wb-panel__cta" disabled={!claimable || busy} onClick={() => claim('/api/world-boss/claim')}>
              {t('worldBoss.claimMilestones')}
            </button>
          </div>
        )}

        {section === 'ranking' && (
          <div className="wb-panel wb-panel--ranking">
            <p className="wb-panel__hint">
              {ranking.closed ? t('worldBoss.rankClosed') : t('worldBoss.rankLive')}
              {/* Сколько всего било босса: без этого «17-е место» ни о чём не
                  говорит — из десяти это плохо, из сотни хорошо. */}
              {ranking.total > 0 && <> · {t('worldBoss.rankTotal', { n: ranking.total })}</>}
            </p>
            <ol className="wb-ranking">
              {/* Сервер отдаёт имя лорда и флаг «это я»: внутренний id аккаунта
                  наружу не уходит. */}
              {ranking.top.map((row) => (
                <li key={row.rank} className={row.isMe ? 'is-me' : ''}>
                  <span className="wb-ranking__place">#{row.rank}</span>
                  <span className="wb-ranking__name">{row.isMe ? t('worldBoss.you') : (row.name || t('hub.lordDefault'))}</span>
                  <span className="wb-ranking__dmg">{fmt(row.damage)}</span>
                </li>
              ))}
              {!ranking.top.length && <li className="wb-ranking__empty">{t('worldBoss.rankEmpty')}</li>}
            </ol>

            {/* За что бороться: награда по занятому месту. Хвост (to = null) —
                все остальные участники. */}
            {!!ranking.rewards?.length && (
              <ul className="wb-rank-rewards">
                {ranking.rewards.map((r) => (
                  <li key={r.from}>
                    <span className="wb-rank-rewards__place">
                      {r.to === r.from ? `#${r.from}` : r.to ? `#${r.from}–${r.to}` : `#${r.from}+`}
                    </span>
                    <span className="wb-rank-rewards__loot">
                      {!!r.crystals && (
                        <span className="wb-loot"><img src={RES_ICON_PATHS.crystals} alt="" />{r.crystals}</span>
                      )}
                      {!!r.shards && (
                        <span className="wb-loot"><img src={SHARD_ICON} alt="" />{r.shards}</span>
                      )}
                      {r.frame && (
                        <span className="wb-loot wb-loot--frame"><img src={CHAMPION_FRAME_ICON} alt="" /></span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <button
              type="button"
              className="wb-panel__cta"
              disabled={!ranking.closed || ranking.rewardClaimed || busy}
              onClick={() => claim('/api/world-boss/claim-rank')}
            >
              {ranking.rewardClaimed ? t('worldBoss.rankTaken') : t('worldBoss.claimRank')}
            </button>
          </div>
        )}

        {/* Нижние вкладки — три ячейки на фоне */}
        <div className="wb-tabs" role="tablist">
          {SECTIONS.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={section === s}
              className={`wb-tabs__btn ${section === s ? 'is-active' : ''}`}
              onClick={() => setSection(s)}
            >
              <img src={ICON(SECTION_ICON[s])} alt="" />
              <span>{t(`worldBoss.tab.${s}`)}</span>
            </button>
          ))}
        </div>
      </div>

      {msg && <p className="wb-msg">{msg}</p>}


      <BattleOverlay battle={battle} bossName={bossName} t={t} onClose={() => { setBattle(null); load(); }} />
    </div>
  );
}
