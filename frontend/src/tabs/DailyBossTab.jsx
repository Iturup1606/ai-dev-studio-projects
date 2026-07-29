import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import ResourceRewardLine from '../components/ResourceRewardLine';
import TabTitleRow from '../components/TabTitleRow';
import { HEROES_CATALOG, HERO_LOCAL } from '../data/heroesCatalog';
import './DailyBossTab.css';

// Полноэкранный бой с боссом дня — тот же BattleScene, что у гильд-босса/войны.
const DailyBossBattleScene = lazy(() => import('../components/BattleScene'));

// Разблокировка с 3 уровня Лорда — как рейтинг (NAV_TABS в appChrome.js).
// Дублирует DAILY_BOSS_UNLOCK_LEVEL из CastleTab, чтобы таб был самодостаточным.
const UNLOCK_LORD_LEVEL = 3;
// Запасной арт, если backend не прислал boss.image.
const FALLBACK_BOSS_ART = '/images/monsters/battle-stance/boss_gravemaw_colossus.webp';

// Ротация босса дня — зеркало backend/daily-boss.js (DAILY_BOSS_FLOORS):
// день года UTC % 5. Нужна для строк «вчера/завтра», когда backend не прислал
// yesterdayBoss/tomorrowBoss. Имена русские — фолбэк, перевод по nameKey.
export const DAILY_BOSS_ROTATION = [
  { id: 'boss_gravemaw_colossus', name: 'Колосс Могильной Пасти', nameKey: 'monster.name.boss_gravemaw_colossus' },
  { id: 'boss_bloodroot_matriarch', name: 'Матриарх Кровавых Корней', nameKey: 'monster.name.boss_bloodroot_matriarch' },
  { id: 'boss_abyssal_chain_tyrant', name: 'Тиран Бездонных Цепей', nameKey: 'monster.name.boss_abyssal_chain_tyrant' },
  { id: 'boss_frosthorn_behemoth', name: 'Мразорогий Бегемот', nameKey: 'monster.name.boss_frosthorn_behemoth' },
  { id: 'boss_stormscale_devourer', name: 'Грозошкурый Пожиратель', nameKey: 'monster.name.boss_stormscale_devourer' },
];

// Индекс ротации по UTC-дате вида 'YYYY-MM-DD' (зеркало dayOfYear бэкенда).
function rotationIndex(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number);
  if (!y || !m || !d) return null;
  const day = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
  return ((day % DAILY_BOSS_ROTATION.length) + DAILY_BOSS_ROTATION.length) % DAILY_BOSS_ROTATION.length;
}

// Нормализация ответа state/attack к плоскому виду: backend 1.8.1 отдаёт
// пул вложенным { pool: { battles, max, regenMs, msUntilNext } }, а таймер —
// относительным msUntilNext. Принимаем и плоский вариант из спеки.
function normalizeState(data, now = Date.now()) {
  const pool = data?.pool || null;
  const battles = pool?.battles ?? data?.battlesLeft ?? 0;
  const max = pool?.max ?? data?.maxBattles ?? 5;
  let nextBattleAt = data?.nextBattleAt || 0;
  if (!nextBattleAt && battles < max && (pool?.msUntilNext || 0) > 0) {
    nextBattleAt = now + pool.msUntilNext;
  }
  return { ...data, battles, max, nextBattleAt };
}

// mm:ss для таймера восстановления попытки (regenMs ~ 12 минут).
function regenClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Оверлей полного боя — зеркало GuildBossBattleOverlay из AllianceTab.
function DailyBossBattleOverlay({ battle, bossName, onClose }) {
  const { t } = useI18n();
  if (!battle?.result) return null;
  const resultInfo = (
    <div className={`siege-battle-outcome ${battle.won ? 'is-win' : ''}`} data-testid="daily-boss-outcome">
      <span className="siege-battle-outcome__kicker">{bossName}</span>
      <strong>{battle.won ? t('dailyBoss.won') : t('dailyBoss.lost')}</strong>
      {battle.reward && (
        <span className="guild-attack-reward">
          <ResourceRewardLine reward={battle.reward} fmt={fmt} iconSize="xs" showPlus />
        </span>
      )}
    </div>
  );
  return (
    <Suspense fallback={<div className="battle-scene battle-scene--loading"><p>{t('dailyBoss.loadingBattle')}</p></div>}>
      <DailyBossBattleScene
        battleResult={battle.result}
        battleMeta={battle.battleMeta}
        opponentName={bossName}
        heroesCatalog={HEROES_CATALOG}
        heroAssets={HERO_LOCAL}
        fmt={fmt}
        onDone={onClose}
        onBackToArena={onClose}
        backLabel={t('dailyBoss.backToBoss')}
        extraResultInfo={resultInfo}
      />
    </Suspense>
  );
}

// Вкладка «Босс дня» (1.8.1). Backend-контракт (backend/routes/daily-boss.js):
//   GET  /api/daily-boss/state/:userId → { boss: { date, bossId, name, image, ... },
//                                          pool: { battles, max, regenMs, msUntilNext } }
//   POST /api/daily-boss/attack { userId } → { won, result, battleMeta, reward,
//                                              boss, pool, user }
export default function DailyBossTab({ userId, lordLevel = 1, onUserUpdate }) {
  const { t } = useI18n();
  const locked = (lordLevel || 1) < UNLOCK_LORD_LEVEL;
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [battle, setBattle] = useState(null);
  const [nowTs, setNowTs] = useState(Date.now());

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const data = await api(`/api/daily-boss/state/${userId}`);
      setState(normalizeState(data));
    } catch (e) {
      setLoadError(normalizeAppError(e));
    }
  }, [userId]);

  useEffect(() => { if (!locked) load(); }, [load, locked]);

  const battlesLeft = state?.battles ?? 0;
  const maxBattles = state?.max ?? 5;
  const nextBattleAt = state?.nextBattleAt || 0;
  const regenActive = !!state && battlesLeft < maxBattles && nextBattleAt > nowTs;

  // Секундные часы, пока идёт восстановление попытки; по нулю — перечитываем состояние.
  useEffect(() => {
    if (!state || battlesLeft >= maxBattles || !nextBattleAt) return undefined;
    const clock = window.setInterval(() => {
      setNowTs(Date.now());
      if (Date.now() >= nextBattleAt) load();
    }, 1000);
    return () => window.clearInterval(clock);
  }, [state, battlesLeft, maxBattles, nextBattleAt, load]);

  async function handleAttack() {
    if (busy || battlesLeft <= 0) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/daily-boss/attack', { userId });
      // Пул и босс приезжают в ответе атаки — счётчик обновляем сразу.
      setState((s) => normalizeState({
        ...(s || {}),
        boss: data.boss || s?.boss,
        pool: data.pool || s?.pool,
      }));
      if (data.result) {
        // Бой показываем оверлеем; состояние перечитаем после закрытия.
        setBattle({
          result: data.result,
          battleMeta: data.battleMeta,
          reward: data.reward,
          won: Boolean(data.won),
        });
      } else {
        await load();
      }
      if (data.user) onUserUpdate?.(data.user);
    } catch (e) {
      // 429 DAILY_BOSS_EMPTY — показываем таймер до следующей попытки.
      if (e?.code === 'DAILY_BOSS_EMPTY' && e.meta?.msUntilNext > 0) {
        setState((s) => (s ? { ...s, battles: 0, nextBattleAt: Date.now() + e.meta.msUntilNext } : s));
      }
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  function closeBattle() {
    setBattle(null);
    load();
  }

  if (locked) {
    return (
      <div className="dboss-wrap" data-testid="daily-boss-locked">
        <TabTitleRow icon="👹" title={t('dailyBoss.title')} />
        <p className="dboss-locked-msg">{t('dailyBoss.locked', { n: UNLOCK_LORD_LEVEL })}</p>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="dboss-wrap">
        <TabTitleRow icon="👹" title={t('dailyBoss.title')} />
        {loadError ? (
          <>
            <p className="sheet-error">{loadError}</p>
            <button type="button" className="btn btn-ghost" onClick={load}>{t('common.retry')}</button>
          </>
        ) : (
          <p className="empty-text">{t('common.loading')}</p>
        )}
      </div>
    );
  }

  const boss = state.boss;
  if (!boss) return <p className="empty-text">{t('dailyBoss.unavailable')}</p>;
  // nameKey приезжает с бэка — локализуем, name остаётся русским фолбэком.
  const bossName = boss.nameKey ? t(boss.nameKey) : boss.name;
  // Вчерашний/завтрашний босс: сначала поля состояния, иначе — вычисляем по
  // ротации (день года UTC % 5, зеркало backend/daily-boss.js).
  const rotIdx = rotationIndex(boss.date);
  const prevBoss = state.yesterdayBoss || state.prevBoss
    || (rotIdx !== null ? DAILY_BOSS_ROTATION[(rotIdx + DAILY_BOSS_ROTATION.length - 1) % DAILY_BOSS_ROTATION.length] : null);
  const nextBoss = state.tomorrowBoss || state.nextBoss
    || (rotIdx !== null ? DAILY_BOSS_ROTATION[(rotIdx + 1) % DAILY_BOSS_ROTATION.length] : null);
  // Превью наград: если backend не прислал state.rewards — статичная часть
  // (зеркало daily-boss.js: пыль ×3 за бой, +3💎 за победу), золото и шансовый
  // дроп описаны текстовой подсказкой.
  const previewBattle = state.rewards?.battle || { heroDust: 3 };
  const previewWin = state.rewards?.win || { crystals: 3 };

  return (
    <div className="dboss-wrap" data-testid="daily-boss-tab">
      {battle?.result && <DailyBossBattleOverlay battle={battle} bossName={bossName} onClose={closeBattle} />}
      <TabTitleRow icon="👹" title={t('dailyBoss.title')} />

      <div className="dboss-card" data-testid="daily-boss-card">
        <div className="dboss-art-wrap">
          <img
            className="dboss-art"
            src={boss.image || FALLBACK_BOSS_ART}
            alt={bossName}
            onError={(e) => { if (e.target.src !== FALLBACK_BOSS_ART) e.target.src = FALLBACK_BOSS_ART; }}
          />
        </div>
        <p className="dboss-name">{bossName}</p>
        {boss.level > 0 && <p className="dboss-lvl">{t('common.lvlShort', { n: boss.level })}</p>}
        <div className="dboss-counter" data-testid="daily-boss-counter">
          <span>{t('dailyBoss.battlesLeft', { n: battlesLeft, max: maxBattles })}</span>
          {regenActive && (
            <span className="dboss-timer" data-testid="daily-boss-timer">
              ⏳ {t('dailyBoss.nextBattleIn', { time: regenClock(nextBattleAt - nowTs) })}
            </span>
          )}
        </div>
        {error && <p className="sheet-error">{error}</p>}
        <button
          type="button"
          className="btn btn-red dboss-attack"
          data-testid="daily-boss-attack-btn"
          disabled={busy || battlesLeft <= 0}
          onClick={handleAttack}
        >
          {busy ? t('dailyBoss.attacking') : t('dailyBoss.attackBtn')}
        </button>
      </div>

      {boss.skills?.length > 0 && (
        <div className="dboss-skills" data-testid="daily-boss-skills">
          {boss.skills.map((skill) => {
            // descKey приезжает с бэка — локализуем, desc остаётся фолбэком.
            const skillDesc = skill.descKey ? t(skill.descKey) : skill.desc;
            return (
              <div className="dboss-skill" key={skill.id || skill.name} title={skillDesc}>
                {skill.icon && <img src={skill.icon} alt="" />}
                <div><b>{skill.nameKey ? t(skill.nameKey) : skill.name}</b>{skillDesc && <span>{skillDesc}</span>}</div>
              </div>
            );
          })}
        </div>
      )}

      <div className="dboss-rewards" data-testid="daily-boss-rewards">
        <b>{t('dailyBoss.rewardsTitle')}</b>
        <span className="dboss-rewards-row">
          {t('dailyBoss.rewardBattle')}: <ResourceRewardLine reward={previewBattle} fmt={fmt} iconSize="xs" />
        </span>
        <span className="dboss-rewards-row">
          {t('dailyBoss.rewardWin')}: <ResourceRewardLine reward={previewWin} fmt={fmt} iconSize="xs" />
        </span>
        {!state.rewards?.battle && !state.rewards?.win && (
          <span className="dboss-rewards-hint">{t('dailyBoss.rewardsHint')}</span>
        )}
      </div>

      {(prevBoss || nextBoss) && (
        <p className="dboss-meta" data-testid="daily-boss-meta">
          {prevBoss && <span>{t('dailyBoss.yesterday', { name: prevBoss.nameKey ? t(prevBoss.nameKey) : prevBoss.name })}</span>}
          {prevBoss && nextBoss && ' · '}
          {nextBoss && <span>{t('dailyBoss.tomorrow', { name: nextBoss.nameKey ? t(nextBoss.nameKey) : nextBoss.name })}</span>}
        </p>
      )}
    </div>
  );
}
