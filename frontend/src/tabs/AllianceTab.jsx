import React, { lazy, Suspense, useState, useEffect, useCallback, useMemo } from 'react';
import TabTitleRow from '../components/TabTitleRow';
import ResourceIcon from '../components/ResourceIcon';
import ResourceRewardLine from '../components/ResourceRewardLine';
import AllianceOnboarding from '../components/AllianceOnboarding';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { allianceHitReward } from '../app/gameUiShared';
import { TAB_ICONS } from '../constants/tabIcons';
import { HEROES_CATALOG, HERO_LOCAL, heroThumbSrc } from '../data/heroesCatalog';

const SiegeBattleScene = lazy(() => import('../components/BattleScene'));

const SHIELD_SHAPES = ['kite', 'heater', 'round', 'wing'];
const EMBLEM_SYMBOLS = ['🐉', '⚔️', '🛡️', '👑', '🔥', '⚡', '💀', '🦅', '🌙', '🗡️', '🐺', '☠️'];
const EMBLEM_COLORS = ['#8b1a1a', '#1a3a6b', '#1a5c3a', '#5c3a1a', '#3a1a5c', '#8b6914', '#2a2a2a', '#6b1a4a'];

const ROLE_CLASS = {
  magister: 'alliance-role--magister',
  officer: 'alliance-role--officer',
  veteran: 'alliance-role--veteran',
  recruit: 'alliance-role--recruit',
};

const ALLIANCE_TAB_ICONS = {
  overview: '/images/alliance/ui/tab-members.webp',
  upgrade: '/images/alliance/ui/tab-hq.webp',
  hq: '/images/alliance/ui/tab-hq.webp',
  siege: '/images/alliance/ui/tab-war.webp',
  war: '/images/alliance/ui/tech-war-horn.webp',
  boss: '/images/alliance/ui/tab-boss.webp',
  chat: '/images/alliance/ui/tab-chat.webp',
  members: '/images/alliance/ui/tab-members.webp',
};

const ALLIANCE_BUILDING_ICONS = {
  council_hall: '/images/alliance/ui/building-council.webp',
  barracks: '/images/alliance/ui/building-barracks.webp',
  treasury: '/images/alliance/ui/building-treasury.webp',
  academy: '/images/alliance/ui/building-academy.webp',
};

const ALLIANCE_TECH_ICONS = {
  war_drill: '/images/alliance/ui/tech-war-drill.webp',
  harvest_rite: '/images/alliance/ui/tech-harvest-rite.webp',
  forge_pact: '/images/alliance/ui/tech-forge-pact.webp',
  glory_banner: '/images/alliance/ui/tech-glory-banner.webp',
  war_horn: '/images/alliance/ui/tech-war-horn.webp',
};

// Маленькие иконки HQ: сундуки альянса и казна.
const ALLIANCE_HQ_ICONS = {
  rewardChest: '/images/alliance/ui/reward-chest.webp',
  treasuryVault: '/images/alliance/ui/treasury-vault.webp',
};

function AllianceIcon({ src, alt = '', className = '' }) {
  return <img src={src} alt={alt} className={`alliance-ui-icon ${className}`.trim()} draggable={false} />;
}

function AllianceEmblem({ emblem, size = 48 }) {
  const e = emblem || { shield: 'kite', symbol: '🛡️', color: '#8b1a1a' };
  return (
    <span
      className={`alliance-emblem alliance-emblem--${e.shield || 'kite'}`}
      style={{ width: size, height: size, background: e.color }}
      title={e.symbol}
    >
      <span className="alliance-emblem__symbol">{e.symbol || '🛡️'}</span>
    </span>
  );
}

function EmblemBuilder({ emblem, onChange }) {
  const { t } = useI18n();
  const e = emblem || { shield: 'kite', symbol: '🛡️', color: EMBLEM_COLORS[0] };
  return (
    <div className="alliance-emblem-builder">
      <div className="alliance-emblem-preview">
        <AllianceEmblem emblem={e} size={64} />
      </div>
      <p className="cds-hint">{t('alliance.emblem.shape')}</p>
      <div className="alliance-picker-row">
        {SHIELD_SHAPES.map((s) => (
          <button
            key={s}
            type="button"
            className={`alliance-picker-btn ${e.shield === s ? 'alliance-picker-active' : ''}`}
            onClick={() => onChange({ ...e, shield: s })}
          >
            <span className={`alliance-emblem alliance-emblem--${s}`} style={{ width: 28, height: 28, background: e.color }} />
          </button>
        ))}
      </div>
      <p className="cds-hint">{t('alliance.emblem.symbol')}</p>
      <div className="alliance-picker-row">
        {EMBLEM_SYMBOLS.map((sym) => (
          <button
            key={sym}
            type="button"
            className={`guild-emblem-btn ${e.symbol === sym ? 'guild-emblem-active' : ''}`}
            onClick={() => onChange({ ...e, symbol: sym })}
          >
            {sym}
          </button>
        ))}
      </div>
      <p className="cds-hint">{t('alliance.emblem.color')}</p>
      <div className="alliance-picker-row">
        {EMBLEM_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={`alliance-color-btn ${e.color === c ? 'alliance-picker-active' : ''}`}
            style={{ background: c }}
            onClick={() => onChange({ ...e, color: c })}
          />
        ))}
      </div>
    </div>
  );
}

function AllianceBrowser({ userId, lordLevel, onJoined, onUserUpdate }) {
  const { t } = useI18n();
  const [list, setList] = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [joinMode, setJoinMode] = useState('open');
  const [emblem, setEmblem] = useState({ shield: 'kite', symbol: '🛡️', color: EMBLEM_COLORS[0] });
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const [listData, cfg] = await Promise.all([
        api('/api/guild/list'),
        api('/api/alliance/config'),
      ]);
      setList(listData.guilds);
      setConfig(cfg);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadList(); }, [loadList]);

  async function handleJoin(guildId) {
    setError('');
    setInfo('');
    try {
      const data = await api('/api/guild/join', { userId, guildId });
      if (data.pending) {
        setInfo(data.message || t('alliance.browser.applied'));
        return;
      }
      onJoined(data.guild);
    } catch (e) {
      setError(normalizeAppError(e));
    }
  }

  async function handleCreate() {
    if (!name.trim()) {
      setError(t('alliance.browser.needName'));
      return;
    }
    setError('');
    try {
      const data = await api('/api/guild/create', {
        userId,
        name: name.trim(),
        icon: emblem.symbol,
        tag: tag.trim() || undefined,
        emblem,
        joinMode,
      });
      if (data.user) onUserUpdate?.(data.user);
      onJoined(data.guild);
    } catch (e) {
      setError(normalizeAppError(e));
    }
  }

  const createCost = config?.createCostCrystals ?? 500;
  const freeLevel = config?.createFreeLordLevel ?? 15;
  const canFreeCreate = lordLevel >= freeLevel;

  return (
    <div className="tab-content alliance-tab">
      <TabTitleRow titleImg={TAB_ICONS.guild} title={t('alliance.title')} helpId="tabs.guild" />
      <p className="altar-desc">{t('alliance.subtitle')}</p>

      {error && <p className="sheet-error">{error}</p>}
      {info && <p className="alliance-info-msg">{info}</p>}

      {!creating ? (
        <button type="button" className="btn btn-gold" onClick={() => setCreating(true)}>
          ➕ {t('alliance.create')}
          {!canFreeCreate && (
            <span className="alliance-create-cost">
              {' · '}{createCost}<ResourceIcon type="crystals" size="xs" />
            </span>
          )}
          {canFreeCreate && <span className="alliance-create-cost">{t('alliance.browser.freeCreate', { n: freeLevel })}</span>}
        </button>
      ) : (
        <div className="guild-create-box alliance-create-box">
          <EmblemBuilder emblem={emblem} onChange={setEmblem} />
          <input
            className="intro-input"
            style={{ marginTop: 10 }}
            placeholder={t('alliance.browser.namePh')}
            maxLength={24}
            value={name}
            onChange={(ev) => setName(ev.target.value)}
          />
          <input
            className="intro-input"
            style={{ marginTop: 8 }}
            placeholder={t('alliance.browser.tagPh')}
            maxLength={4}
            value={tag}
            onChange={(ev) => setTag(ev.target.value.toUpperCase())}
          />
          <div className="alliance-join-mode" style={{ marginTop: 10 }}>
            <label className="cds-hint">{t('alliance.browser.joinMode')}</label>
            <select className="intro-input" value={joinMode} onChange={(ev) => setJoinMode(ev.target.value)}>
              <option value="open">{t('alliance.browser.joinOpen')}</option>
              <option value="application">{t('alliance.browser.joinApp')}</option>
            </select>
          </div>
          <div className="summon-buttons" style={{ marginTop: 10 }}>
            <button type="button" className="btn btn-gold" onClick={handleCreate}>{t('alliance.browser.createBtn')}</button>
            <button type="button" className="btn btn-ghost" onClick={() => setCreating(false)}>{t('common.cancel')}</button>
          </div>
        </div>
      )}

      <h4 className="section-title">{t('alliance.browser.existing')}</h4>
      {loading ? (
        <p className="empty-text">{t('common.loading')}</p>
      ) : list?.length === 0 ? (
        <p className="empty-text">{t('alliance.browser.empty')}</p>
      ) : (
        <div className="guild-list">
          {list?.map((g) => (
            <div key={g.id} className="guild-list-row">
              <AllianceEmblem emblem={g.emblem || { symbol: g.icon }} size={40} />
              <div className="guild-list-info">
                <p className="guild-list-name">
                  [{g.tag || '???'}] {g.name}
                  <span className="alliance-lvl-badge"> {t('alliance.lvlShort', { n: g.level || 1 })}</span>
                </p>
                <p className="guild-list-sub">
                  {t('alliance.browser.rowMeta', { count: g.memberCount, max: g.maxMembers, lvl: g.minLordLevel || 1 })}
                  {g.joinMode === 'application' ? t('alliance.browser.byApp') : ''}
                </p>
              </div>
              <button
                type="button"
                className="btn-tiny"
                disabled={g.memberCount >= g.maxMembers}
                onClick={() => handleJoin(g.id)}
              >
                {g.memberCount >= g.maxMembers ? t('alliance.full') : g.joinMode === 'application' ? t('alliance.apply') : t('alliance.join')}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const DATE_LOCALES = { ru: 'ru-RU', en: 'en-US', zh: 'zh-CN' };

// Полноэкранный бой с гильд-боссом — тот же BattleScene, что у штурма фортов.
function GuildBossBattleOverlay({ battle, bossName, onClose }) {
  const { t } = useI18n();
  if (!battle?.result) return null;
  // 1.5.2: награда за удар уходит альянсу ({ treasuryGold, glory, toAlliance }) —
  // ResourceRewardLine её не видит (нет в RES_META), показываем отдельной строкой.
  const hitReward = allianceHitReward(battle.reward);
  const resultInfo = (
    <div className={`siege-battle-outcome ${battle.defeated ? 'is-win' : ''}`}>
      <span className="siege-battle-outcome__kicker">{bossName}</span>
      <strong>{t('alliance.boss.damageDealt', { n: fmt(battle.damageDealt) })}</strong>
      <span className="guild-attack-reward">
        {hitReward ? (
          <span>{t('alliance.boss.hitReward', { gold: fmt(hitReward.gold), glory: fmt(hitReward.glory) })}</span>
        ) : (
          <ResourceRewardLine reward={battle.reward} fmt={fmt} iconSize="xs" showPlus />
        )}
      </span>
      {battle.defeated && (
        <span className="guild-attack-defeat-msg">
          {t('alliance.boss.defeatedAll', { gold: fmt(battle.rewardAll?.gold) })}
          <ResourceIcon type="gold" size="xs" />
        </span>
      )}
    </div>
  );
  return (
    <Suspense fallback={<div className="battle-scene battle-scene--loading"><p>{t('alliance.boss.loadingBattle')}</p></div>}>
      <SiegeBattleScene
        battleResult={battle.result}
        battleMeta={battle.battleMeta}
        opponentName={bossName}
        heroesCatalog={HEROES_CATALOG}
        heroAssets={HERO_LOCAL}
        fmt={fmt}
        onDone={onClose}
        onBackToArena={onClose}
        backLabel={t('alliance.boss.backToBoss')}
        extraResultInfo={resultInfo}
      />
    </Suspense>
  );
}

function AllianceBossPanel({ userId, guild, heroes, battleTeam, squads: squadsProp, squadPowers, freeSquads, onAfterAttack }) {
  const { t, locale } = useI18n();
  const [fighting, setFighting] = useState(false);
  const [bossBattle, setBossBattle] = useState(null);
  const [error, setError] = useState('');
  const [attacksRemaining, setAttacksRemaining] = useState(guild.boss?.attacksRemaining ?? guild.boss?.dailyLimit ?? 5);
  // Остаток попыток приезжает с сервера (boss.attacksRemaining) — синхронизируем,
  // чтобы после перезагрузки/обновления гильдии показывался реальный баланс.
  useEffect(() => {
    const fromServer = guild.boss?.attacksRemaining;
    if (typeof fromServer === 'number') setAttacksRemaining(fromServer);
  }, [guild.boss?.attacksRemaining]);
  // Восстановление отряда после поражения (boss.recoverUntil с сервера).
  const [recoverUntil, setRecoverUntil] = useState(guild.boss?.recoverUntil || 0);
  useEffect(() => {
    const fromServer = guild.boss?.recoverUntil;
    if (typeof fromServer === 'number') setRecoverUntil(fromServer);
  }, [guild.boss?.recoverUntil]);
  const [nowTs, setNowTs] = useState(Date.now());
  useEffect(() => {
    if (!recoverUntil || recoverUntil <= Date.now()) return undefined;
    const clock = window.setInterval(() => setNowTs(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, [recoverUntil]);
  const recoverSec = Math.max(0, Math.ceil((recoverUntil - nowTs) / 1000));
  const recovering = recoverSec > 0;
  const recoverClock = `${Math.floor(recoverSec / 60)}:${String(recoverSec % 60).padStart(2, '0')}`;
  const [squadIdx, setSquadIdx] = useState(0);
  // Отряды: с сервера; fallback — боевой состав, если поле ещё не приехало.
  const squads = useMemo(() => (
    Array.isArray(squadsProp) && squadsProp.length === 3 ? squadsProp : [battleTeam || [], [], []]
  ), [squadsProp, battleTeam]);
  // Копающий отряд определяем по freeSquads (индексы свободных отрядов с сервера).
  const squadMining = (i) => Array.isArray(freeSquads) && !freeSquads.includes(i);
  const squadUids = squads[squadIdx] || [];
  const squadBusy = squadMining(squadIdx);

  async function handleAttack() {
    if (!squadUids.length) {
      setError(t('alliance.boss.needSquad'));
      return;
    }
    setFighting(true);
    setError('');
    try {
      const data = await api('/api/guild/boss/attack', { userId, squadIndex: squadIdx });
      setAttacksRemaining(data.attacksRemaining ?? 0);
      setRecoverUntil(data.recoverUntil || 0);
      if (data.result) {
        // Результат и обновление профиля применим после закрытия оверлея боя.
        setBossBattle({
          result: data.result,
          battleMeta: data.battleMeta,
          damageDealt: data.damageDealt,
          defeated: data.defeated,
          rewardAll: data.rewardAll,
          reward: data.reward,
          bossChestDrop: data.bossChestDrop,
          guild: data.guild,
          user: data.user,
        });
      } else {
        if (data.user) onAfterAttack(data.guild, data.user);
        else onAfterAttack(data.guild);
      }
    } catch (e) {
      // 429 SQUAD_RECOVERING — показываем таймер восстановления на кнопке.
      if (e?.code === 'SQUAD_RECOVERING' && e.meta?.recoverUntil) setRecoverUntil(e.meta.recoverUntil);
      setError(normalizeAppError(e));
    }
    setFighting(false);
  }

  function closeBattle() {
    const b = bossBattle;
    setBossBattle(null);
    if (b) {
      if (b.user) onAfterAttack(b.guild, b.user);
      else onAfterAttack(b.guild);
    }
  }

  const boss = guild.boss;
  if (!boss) return <p className="empty-text">{t('alliance.boss.unavailable')}</p>;
  const hpPct = Math.max(0, Math.min(100, boss.maxHp ? (boss.hp / boss.maxHp) * 100 : 0));
  const eventAt = boss.active ? boss.endsAt : boss.nextStartsAt;
  const eventLabel = boss.active ? t('alliance.boss.tillGone') : boss.hp <= 0 ? t('alliance.boss.defeatedNext') : t('alliance.boss.nextRaid');
  const eventDate = eventAt ? new Date(eventAt).toLocaleString(DATE_LOCALES[locale] || 'en-US', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : t('alliance.boss.soon');

  return (
    <div className="guild-boss-wrap">
      {bossBattle?.result && (
        <GuildBossBattleOverlay battle={bossBattle} bossName={boss.name} onClose={closeBattle} />
      )}
      <div className="guild-boss-card">
        <div className="guild-boss-art-wrap">
          <img className="guild-boss-art" src={boss.icon} alt={boss.name} />
        </div>
        <p className="guild-boss-name">{boss.name}</p>
        <p className="guild-boss-lvl">{t('alliance.boss.raidLevel', { n: boss.level })}</p>
        <div className="guild-boss-event-meta">
          <span>⏳ {eventLabel}: <b>{eventDate}</b></span>
          <span>{t('alliance.boss.attemptsToday', { n: attacksRemaining, max: boss.dailyLimit || 5 })}</span>
        </div>
        <div className="guild-boss-hp-track">
          <div className="guild-boss-hp-fill" style={{ width: `${hpPct}%` }} />
        </div>
        <p className="guild-boss-hp-text">{t('alliance.boss.hpText', { hp: fmt(boss.hp), max: fmt(boss.maxHp) })}</p>
      </div>

      <div className="guild-boss-skills">
        {boss.skills?.map((skill) => (
          <div className="guild-boss-skill" key={skill.id} title={skill.desc}>
            <img src={skill.icon} alt="" />
            <div><b>{skill.name}</b><span>{skill.desc}</span></div>
          </div>
        ))}
      </div>

      <div className="guild-boss-rewards">
        <b>{t('alliance.boss.killReward')}</b>
        <ResourceRewardLine reward={boss.rewards} fmt={fmt} iconSize="xs" />
        <span>🎁 {boss.rewards?.chest}</span>
      </div>

      {boss.damageLog?.length > 0 && (
        <div className="guild-boss-leaderboard">
          <b>{t('alliance.boss.contribution')}</b>
          {boss.damageLog.slice(0, 5).map((row, i) => <span key={row.userId}>{i + 1}. {row.name} — {fmt(row.damage)}</span>)}
        </div>
      )}

      {error && <p className="sheet-error">{error}</p>}

      <p className="cds-hint">{t('alliance.boss.pickSquad')}</p>
      <div className="boss-squad-picker" aria-label={t('alliance.boss.pickSquad')}>
        <div className="boss-squad-picker__tabs">
          {[0, 1, 2].map((i) => (
            <button
              key={i}
              type="button"
              className={`boss-squad-tab${squadIdx === i ? ' boss-squad-tab--active' : ''}${squadMining(i) ? ' boss-squad-tab--mining' : ''}`}
              onClick={() => setSquadIdx(i)}
            >
              <span className="boss-squad-tab__name">
                {t('heroes.squadTab', { n: i + 1 })}
                {squadMining(i) && <em className="boss-squad-tab__mining" title={t('alliance.boss.squadMining')}>⛏</em>}
              </span>
              <span className="boss-squad-tab__power">⚔️{fmt(squadPowers?.[i] || 0)}</span>
            </button>
          ))}
        </div>
        <div className="boss-squad-picker__cards">
          {[0, 1, 2].map((slot) => {
            const uid = squadUids[slot];
            const h = uid ? heroes.find((x) => x.uid === uid) : null;
            if (!h) {
              return (
                <span key={slot} className="squad-card squad-card--empty">
                  <span className="squad-card__q">?</span>
                  <span className="squad-card__unknown">{t('heroes.emptySlot')}</span>
                </span>
              );
            }
            return (
              <span key={slot} className="squad-card">
                <img
                  className="squad-card__img"
                  src={heroThumbSrc(h.templateId)}
                  alt={h.name}
                  onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
                />
                <span className="squad-card__lvl">{h.level}</span>
                <span className="squad-card__stars">{'★'.repeat(h.stars || 1)}</span>
              </span>
            );
          })}
        </div>
        {squadBusy && <p className="boss-squad-picker__hint">{t('alliance.boss.squadMining')}</p>}
        {!squadBusy && squadUids.length === 0 && <p className="boss-squad-picker__hint">{t('alliance.boss.squadEmpty')}</p>}
      </div>

      <button
        type="button"
        className="btn btn-red guild-boss-fight-btn"
        disabled={!boss.active || !squadUids.length || squadBusy || fighting || attacksRemaining <= 0 || recovering}
        onClick={handleAttack}
      >
        {fighting ? t('alliance.boss.fighting') : recovering ? t('alliance.boss.recovering', { time: recoverClock }) : boss.active ? t('alliance.boss.attackSquad', { n: squadIdx + 1 }) : t('alliance.boss.raidDone')}
      </button>
    </div>
  );
}

function AllianceHQPanel({ userId, guild, allianceGlory, canManage, isMagister, onUpdate, onUserUpdate }) {
  const { t } = useI18n();
  const [donateAmt, setDonateAmt] = useState('');
  const [treasury, setTreasury] = useState({ gold: 0, wood: 0, stone: 0, iron: 0 });
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState({
    tag: guild.tag || '',
    joinMode: guild.joinMode || 'open',
    minLordLevel: guild.minLordLevel || 1,
    emblem: guild.emblem,
  });

  useEffect(() => {
    api('/api/alliance/config').then(setConfig).catch(() => {});
  }, []);

  const xpPct = guild.gloryXpNext
    ? Math.min(100, Math.round((guild.gloryXp / guild.gloryXpNext) * 100))
    : 100;

  async function donateGlory() {
    const amount = parseInt(donateAmt, 10);
    if (!amount || amount <= 0) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/donate-glory', { userId, amount });
      onUpdate(data.alliance);
      onUserUpdate?.(data.user);
      setDonateAmt('');
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  async function donateResources() {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/treasury/donate', { userId, ...treasury });
      onUpdate(data.alliance);
      onUserUpdate?.(data.user);
      setTreasury({ gold: 0, wood: 0, stone: 0, iron: 0 });
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  async function upgradeBuilding(buildingId) {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/building/upgrade', { userId, buildingId });
      onUpdate(data.alliance);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  async function upgradeTech(techId) {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/tech/upgrade', { userId, techId });
      onUpdate(data.alliance);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  async function saveSettings() {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/settings', {
        userId,
        tag: settings.tag,
        joinMode: settings.joinMode,
        minLordLevel: settings.minLordLevel,
        emblem: settings.emblem,
      });
      onUpdate(data.alliance);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  async function helpAll() {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/help/click', { userId });
      onUpdate(data.alliance);
      onUserUpdate?.(data.user);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  // 1.5.8: сундук исчезает из списка после того, как ИМЕННО этот игрок его
  // забрал (сундук общий для альянса — claimedBy хранит id всех получивших).
  const unclaimedChests = (guild.chests || []).filter((c) => !(c.claimedBy || []).includes(userId));

  async function claimAllChests() {
    setBusy(true);
    setError('');
    let lastAlliance = null;
    let lastUser = null;
    let failed = 0;
    // Забираем каждый сундук независимо: сбой одного (гонка/уже забран) не должен
    // прерывать остальные — раньше первая ошибка оставляла «висящие» сундуки.
    for (const c of unclaimedChests) {
      try {
        const data = await api('/api/alliance/chest/claim', { userId, chestId: c.id });
        if (data.alliance) lastAlliance = data.alliance;
        if (data.user) lastUser = data.user;
      } catch { failed += 1; }
    }
    if (lastAlliance) onUpdate(lastAlliance);
    if (lastUser) onUserUpdate?.(lastUser);
    if (failed && failed === unclaimedChests.length) setError(t('alliance.hq.claimAllFailed'));
    setBusy(false);
  }

  const buildings = config?.buildings || {};
  const techTree = config?.techTree || [];

  return (
    <div className="alliance-hq">
      <div className="alliance-hq-art">
        <div className="alliance-hq-flags" style={{ '--alliance-color': guild.emblem?.color || '#8b1a1a' }}>
          <AllianceEmblem emblem={guild.emblem} size={72} />
          <p className="alliance-hq-caption">{t('alliance.hq.fortCaption', { tag: guild.tag })}</p>
        </div>
      </div>

      <div className="alliance-xp-bar">
        <div className="alliance-xp-fill" style={{ width: `${xpPct}%` }} />
        <span>{t('alliance.hq.levelXp', { level: guild.level, xp: fmt(guild.gloryXp), next: fmt(guild.gloryXpNext) })}</span>
      </div>

      <div className="alliance-contrib-row">
        <span>{t('alliance.hq.yourGlory', { n: '' })}<b>{fmt(allianceGlory)}</b></span>
        <input
          className="intro-input alliance-donate-input"
          type="number"
          min={1}
          placeholder={t('alliance.hq.amountPh')}
          value={donateAmt}
          onChange={(ev) => setDonateAmt(ev.target.value)}
        />
        <button type="button" className="btn btn-gold btn-tiny" disabled={busy} onClick={donateGlory}>{t('alliance.donate')}</button>
        <button type="button" className="btn btn-ghost btn-tiny" disabled={busy} onClick={helpAll}>{t('alliance.helpAll')}</button>
      </div>

      {unclaimedChests.length > 0 && (
        <div className="alliance-chests">
          <div className="alliance-chests-head">
            <h4 className="section-title">{t('alliance.hq.chests')}</h4>
            {unclaimedChests.length > 1 && (
              <button type="button" className="btn btn-gold btn-tiny" disabled={busy} onClick={claimAllChests}>
                {t('alliance.hq.claimAllChests')}
              </button>
            )}
          </div>
          {unclaimedChests.map((c) => (
            <AllianceChestRow key={c.id} chest={c} userId={userId} onClaim={(a, u) => { onUpdate(a); onUserUpdate?.(u); }} />
          ))}
        </div>
      )}

      {isMagister && (
        <div className="alliance-settings">
          <h4 className="section-title">{t('alliance.hq.settings')}</h4>
          <EmblemBuilder emblem={settings.emblem} onChange={(e) => setSettings({ ...settings, emblem: e })} />
          <input
            className="intro-input"
            style={{ marginTop: 8 }}
            placeholder={t('alliance.hq.tagPh')}
            maxLength={4}
            value={settings.tag}
            onChange={(ev) => setSettings({ ...settings, tag: ev.target.value.toUpperCase() })}
          />
          <select
            className="intro-input"
            style={{ marginTop: 8 }}
            value={settings.joinMode}
            onChange={(ev) => setSettings({ ...settings, joinMode: ev.target.value })}
          >
            <option value="open">{t('alliance.browser.joinOpen')}</option>
            <option value="application">{t('alliance.browser.joinApp')}</option>
          </select>
          <input
            className="intro-input"
            style={{ marginTop: 8 }}
            type="number"
            min={1}
            max={50}
            placeholder={t('alliance.hq.minLordPh')}
            value={settings.minLordLevel}
            onChange={(ev) => setSettings({ ...settings, minLordLevel: parseInt(ev.target.value, 10) || 1 })}
          />
          <button type="button" className="btn btn-gold btn-tiny" style={{ marginTop: 8 }} disabled={busy} onClick={saveSettings}>
            {t('common.save')}
          </button>
        </div>
      )}

      <h4 className="section-title">{t('alliance.hq.buildings')}</h4>
      <div className="alliance-buildings-grid">
        {Object.values(buildings).map((b) => {
          const lvl = guild.buildings?.[b.id] || 1;
          const maxed = lvl >= b.maxLevel;
          // Стоимость следующего уровня (та же формула, что на бэке: base × costScale^lvl).
          const cost = maxed ? null : {
            glory: Math.round((b.baseCost?.glory || 0) * Math.pow(b.costScale || 1.4, lvl)),
            gold: Math.round((b.baseCost?.gold || 0) * Math.pow(b.costScale || 1.4, lvl)),
          };
          return (
            <div key={b.id} className="alliance-building-card">
              <AllianceIcon src={ALLIANCE_BUILDING_ICONS[b.id] || b.icon} className="alliance-building-icon" />
              <p className="alliance-building-name">{b.name}</p>
              {b.desc && <p className="alliance-building-desc">{b.desc}</p>}
              <p className="alliance-building-lvl">{t('alliance.hq.buildingLvl', { n: lvl, max: b.maxLevel })}</p>
              {cost && (
                <p className="alliance-building-cost">
                  🏅 {fmt(cost.glory)}
                  {' · '}
                  <ResourceIcon type="gold" size="xs" /> {fmt(cost.gold)}
                </p>
              )}
              {maxed && <p className="alliance-building-cost alliance-building-cost--max">{t('alliance.hq.maxLevel')}</p>}
              {canManage && !maxed && (
                <button type="button" className="btn-tiny" disabled={busy} onClick={() => upgradeBuilding(b.id)}>
                  {t('alliance.hq.upgrade')}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <h4 className="section-title">{t('alliance.hq.tech')}</h4>
      <div className="alliance-tech-list">
        {techTree.map((tech) => {
          const lvl = guild.tech?.[tech.id] || 0;
          const maxed = lvl >= tech.maxLevel;
          const unit = tech.unit || '%';
          const curBonus = lvl * (tech.perLevel || 0);
          const nextBonus = curBonus + (tech.perLevel || 0);
          const cost = maxed ? null : Math.round((tech.baseCost || 0) * Math.pow(tech.costScale || 1.5, lvl));
          return (
            <div key={tech.id} className="alliance-tech-row">
              <AllianceIcon src={ALLIANCE_TECH_ICONS[tech.id] || tech.icon} className="alliance-tech-icon" />
              <div className="alliance-tech-body">
                <p className="alliance-tech-name">{tech.name} <span className="alliance-tech-lvl">{lvl}/{tech.maxLevel}</span></p>
                {tech.desc && <p className="alliance-tech-desc">{tech.desc}</p>}
                <p className="alliance-tech-effect">
                  {t('alliance.hq.techEffect', { cur: `+${curBonus}${unit}` })}
                  {!maxed && <span className="alliance-tech-effect__next"> → +{nextBonus}{unit}</span>}
                </p>
                {cost != null && <p className="alliance-tech-cost">🏅 {fmt(cost)}</p>}
              </div>
              {canManage && !maxed && (
                <button type="button" className="btn-tiny alliance-tech-btn" disabled={busy} onClick={() => upgradeTech(tech.id)}>+</button>
              )}
            </div>
          );
        })}
      </div>

      <h4 className="section-title">
        <AllianceIcon src={ALLIANCE_HQ_ICONS.treasuryVault} className="alliance-treasury-icon" />
        {t('alliance.hq.treasuryTitle', { pct: guild.combatBonusPct || 0 })}
      </h4>
      <p className="cds-hint alliance-treasury-balance">
        <ResourceRewardLine
          reward={{
            gold: guild.treasury?.gold || 0,
            wood: guild.treasury?.wood || 0,
            stone: guild.treasury?.stone || 0,
            iron: guild.treasury?.iron || 0,
          }}
          fmt={fmt}
          iconSize="xs"
        />
      </p>
      <div className="alliance-treasury-donate">
        {['gold', 'wood', 'stone', 'iron'].map((k) => (
          <input
            key={k}
            className="intro-input"
            type="number"
            min={0}
            placeholder={t(`resources.${k}`)}
            value={treasury[k] || ''}
            onChange={(ev) => setTreasury({ ...treasury, [k]: parseInt(ev.target.value, 10) || 0 })}
          />
        ))}
        <button type="button" className="btn btn-gold btn-tiny" disabled={busy} onClick={donateResources}>{t('alliance.hq.toTreasury')}</button>
      </div>

      {error && <p className="sheet-error">{error}</p>}
    </div>
  );
}

function AllianceChestRow({ chest, userId, onClaim }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  async function claim() {
    setBusy(true);
    try {
      const data = await api('/api/alliance/chest/claim', { userId, chestId: chest.id });
      onClaim(data.alliance, data.user);
    } catch { /* ignore */ }
    setBusy(false);
  }
  const rewards = Object.entries(chest.rewards || {}).filter(([, v]) => v).map(([k, v]) => `${v} ${t(`resources.${k}`) || k}`).join(', ');
  // chest.reason — сырой ключ события (напр. legendary_summon). Показываем
  // человекочитаемую подпись; для неизвестных причин — общий заголовок.
  const reasonKey = `alliance.chestReason.${chest.reason}`;
  const reasonText = t(reasonKey);
  const reasonLabel = (!chest.reason || reasonText === reasonKey) ? t('alliance.chestReason.default') : reasonText;
  return (
    <div className="alliance-chest-row">
      <AllianceIcon src={ALLIANCE_HQ_ICONS.rewardChest} className="alliance-chest-icon" />
      <span>{reasonLabel}</span>
      <span className="cds-hint">{rewards}</span>
      <button type="button" className="btn-tiny" disabled={busy} onClick={claim}>{t('common.claim')}</button>
    </div>
  );
}

// Органичные территории (кривые Безье) под биомы карты — без прямых углов.
// viewBox 0 0 100 56, preserveAspectRatio="none". Ключи = id фортов.
const WAR_TERRITORY_PATHS = {
  frost_spire: 'M3 9 C 4 4, 15 2, 27 3 C 39 4, 49 4, 49 12 C 49 18, 41 22, 30 22 C 18 22, 8 19, 4 15 C 3 13, 3 11, 3 9 Z',
  ash_bastion: 'M51 12 C 51 4, 61 3, 73 3 C 85 3, 96 4, 97 9 C 97 11, 97 13, 96 15 C 92 19, 82 22, 70 22 C 59 22, 51 18, 51 12 Z',
  violet_pagoda: 'M3 32 C 3 26, 13 25, 24 26 C 36 27, 45 28, 44 37 C 43 48, 31 53, 18 52 C 9 51, 3 44, 3 36 C 3 34, 3 33, 3 32 Z',
  harbor_citadel: 'M55 33 C 56 27, 66 26, 76 27 C 88 28, 97 30, 97 40 C 97 50, 85 53, 72 52 C 61 51, 54 43, 55 33 Z',
  blood_crossroads: 'M49 35 C 55 36, 59 40, 58 45 C 57 50, 53 52, 49 52 C 45 52, 41 50, 40 45 C 39 40, 43 36, 49 35 Z',
  crimson_throne: 'M50 12 C 58 13, 63 17, 62 23 C 61 30, 56 34, 50 34 C 44 34, 39 30, 38 23 C 37 17, 42 13, 50 12 Z',
};

// Остаток времени: часы/минуты — через i18n, короткий формат mm:ss — без локализации.
function fortTimeLeft(timestamp, now, t) {
  if (!timestamp || timestamp <= now) return '';
  const total = Math.ceil((timestamp - now) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0 ? t('alliance.warMap.timeHm', { h: hours, m: minutes }) : `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function SiegeBattleOverlay({ assault, onClose }) {
  const { t } = useI18n();
  if (!assault?.result) return null;
  const resultInfo = (
    <div className={`siege-battle-outcome ${assault.won ? 'is-win' : 'is-loss'}`}>
      <span className="siege-battle-outcome__kicker">{assault.battleMeta?.territory}</span>
      <strong>{assault.won ? t('alliance.warMap.wallLostHp', { dmg: fmt(assault.damage) }) : t('alliance.warMap.wallHeld')}</strong>
      <span>
        {assault.captured
          ? t('alliance.warMap.fortFallen')
          : t('alliance.warMap.assaultLimit', { cap: fmt(assault.damageCap) })}
      </span>
    </div>
  );
  return (
    <Suspense fallback={<div className="battle-scene battle-scene--loading"><p>{t('alliance.warMap.loadingAssault')}</p></div>}>
      <SiegeBattleScene
        battleResult={assault.result}
        battleMeta={assault.battleMeta}
        opponentName={assault.defenderName}
        heroesCatalog={HEROES_CATALOG}
        heroAssets={HERO_LOCAL}
        fmt={fmt}
        onDone={onClose}
        onBackToArena={onClose}
        backLabel={t('alliance.warMap.backToMapLabel')}
        extraResultInfo={resultInfo}
      />
    </Suspense>
  );
}

function AllianceWarPanel({ userId, guild, heroes, battleTeam, canManage, onUpdate, onUserUpdate, guildList, warBoard = [], t }) {
  const { locale } = useI18n();
  // Подписи уровней форта — через i18n (вместо бывшей константы FORT_TIER_LABELS).
  const tierLabels = {
    outpost: t('alliance.warMap.tierOutpost'),
    fortified: t('alliance.warMap.tierFortified'),
    citadel: t('alliance.warMap.tierCitadel'),
  };
  const [forts, setForts] = useState([]);
  const [selectedFortId, setSelectedFortId] = useState('crimson_throne');
  const [openedFortId, setOpenedFortId] = useState(null); // null → карта; id → экран замка
  const [defenseDraft, setDefenseDraft] = useState([]);
  const [assaultResult, setAssaultResult] = useState(null);
  const [battleOpen, setBattleOpen] = useState(false);
  const [preparingFortId, setPreparingFortId] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [targetWar, setTargetWar] = useState('');
  const [raidTarget, setRaidTarget] = useState('');
  const [warTargets, setWarTargets] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastRaid, setLastRaid] = useState(null);

  const loadForts = useCallback(async () => {
    try {
      const data = await api(`/api/alliance/forts/${userId}`);
      setForts(data.forts || []);
    } catch { /* ignore */ }
  }, [userId]);

  useEffect(() => {
    loadForts();
    const poll = window.setInterval(loadForts, 15000);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearInterval(poll); window.clearInterval(clock); };
  }, [loadForts]);

  const selectedFort = forts.find((fort) => fort.id === selectedFortId) || forts[0];
  const openedFort = openedFortId ? forts.find((fort) => fort.id === openedFortId) : null;
  const siegeSquad = (battleTeam || []).map((uid) => (heroes || []).find((hero) => hero.uid === uid)).filter(Boolean);
  const ownedCapitals = forts.filter((fort) => fort.capital && fort.isYours).length;
  const ownerName = useCallback((allianceId) => {
    if (!allianceId) return t('alliance.warMap.neutral');
    if (allianceId === guild.id) return `[${guild.tag}] ${guild.name}`;
    const owner = guildList?.find((entry) => entry.id === allianceId);
    return owner ? `[${owner.tag}] ${owner.name}` : t('alliance.warMap.unknownAlliance');
  }, [guild.id, guild.name, guild.tag, guildList, t]);
  const memberName = useCallback((uid) => {
    const m = (guild.members || []).find((mm) => mm.id === uid);
    return m?.firstName || t('alliance.warMap.fighterFallback');
  }, [guild.members, t]);

  useEffect(() => {
    setDefenseDraft((selectedFort?.defense || []).map((slot) => slot.userId));
    setAssaultResult(null);
    setBattleOpen(false);
    setPreparingFortId(null);
  }, [selectedFortId, selectedFort?.id]);

  useEffect(() => {
    if (!guild.activeWar) {
      setWarTargets([]);
      return;
    }
    api(`/api/alliance/war/targets/${userId}`)
      .then((d) => setWarTargets(d.targets || []))
      .catch(() => setWarTargets([]));
  }, [userId, guild.activeWar]);

  async function attackFort(fortId) {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/forts/attack', { userId, fortId });
      setForts(data.forts || []);
      setAssaultResult(data);
      setBattleOpen(Boolean(data.result));
      onUpdate(data.alliance);
      if (data.user) onUserUpdate?.(data.user);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  async function saveDefense() {
    if (!selectedFort) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/forts/defense', {
        userId,
        fortId: selectedFort.id,
        defenderUserIds: defenseDraft.filter(Boolean),
      });
      setForts(data.forts || []);
      onUpdate(data.alliance);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  async function declareWar() {
    if (!targetWar) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/war/declare', { userId, targetAllianceId: targetWar });
      onUpdate(data.alliance);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  async function raid() {
    if (!raidTarget) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/war/raid', { userId, targetUserId: raidTarget });
      setLastRaid(data);
      onUpdate(data.alliance);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  const war = guild.activeWar;
  const enemies = guildList?.filter((g) => g.id !== guild.id) || [];
  const opponentId = war ? (war.attackerId === guild.id ? war.defenderId : war.attackerId) : null;
  const opponentGuild = opponentId ? guildList?.find((g) => g.id === opponentId) : null;
  const opponentName = opponentGuild ? `[${opponentGuild.tag}] ${opponentGuild.name}` : opponentId;

  const myAtt = openedFort?.myAttempts || { remaining: 5, nextAt: null };

  return (
    <div className="alliance-war">
      {battleOpen && assaultResult?.result && (
        <SiegeBattleOverlay assault={assaultResult} onClose={() => setBattleOpen(false)} />
      )}

      {!openedFort ? (
        // ── КАРТА НА ВЕСЬ ЭКРАН ──
        <section className="war-map-shell" aria-label={t('alliance.warMap.ariaLabel')}>
          <div className="war-map-head">
            <div>
              <span className="war-map-kicker">{t('alliance.warMap.kicker')}</span>
              <h3>{t('alliance.warMap.title')}</h3>
            </div>
            <div className={`war-throne-key ${ownedCapitals >= 2 ? 'is-open' : ''}`}>
              <span>{t('alliance.warMap.throneAccess')}</span>
              <strong>{t('alliance.warMap.capitalsOwned', { owned: ownedCapitals })}</strong>
            </div>
          </div>

          <div className="war-map-stage war-map-stage--full">
            <img src="/assets/maps/alliance-war-map-v2.webp" alt={t('alliance.warMap.mapAlt')} className="war-map-art" draggable={false} />
            <svg className="war-map-regions" viewBox="0 0 100 56" preserveAspectRatio="none" aria-hidden="true">
              {Object.entries(WAR_TERRITORY_PATHS).map(([fortId, path]) => (
                <path
                  key={fortId}
                  d={path}
                  className={selectedFortId === fortId ? `is-selected region-${fortId}` : `region-${fortId}`}
                  onClick={() => { setSelectedFortId(fortId); setOpenedFortId(fortId); }}
                />
              ))}
            </svg>
          </div>
          <p className="war-map-hint">{t('alliance.warMap.mapHint')}</p>
        </section>
      ) : (
        // ── ЭКРАН ЗАМКА ──
        <section className="war-castle-screen">
          <button type="button" className="war-castle-back" onClick={() => setOpenedFortId(null)}>{t('alliance.warMap.backToMap')}</button>

          <div className={`war-fort-sheet biome-${openedFort.id}`}>
            <div className="war-fort-sheet__title">
              <span className="war-fort-sheet__crest">{openedFort.icon}</span>
              <div>
                <p>{openedFort.territory} · {openedFort.biome}</p>
                <h4>{openedFort.name}</h4>
              </div>
              <span className={`war-state-badge state-${openedFort.state}`}>
                {openedFort.state === 'shield' ? t('alliance.warMap.stateShield') : openedFort.state === 'siege' ? t('alliance.warMap.stateSiege') : t('alliance.warMap.stateOpen')}
              </span>
            </div>

            <div className="war-fort-owner">
              <span>{t('alliance.warMap.owner')}</span>
              <strong>{ownerName(openedFort.ownerAllianceId)}</strong>
              <span>{tierLabels[openedFort.tier]} · {t('alliance.warMap.defenseSlots', { slots: openedFort.defenseSlots })}</span>
            </div>

            <div className="war-fort-hp-row">
              <div className="war-fort-hp-label">
                <span>{t('alliance.warMap.castleHp')}</span>
                <strong>{fmt(openedFort.hp)} / {fmt(openedFort.maxHp)}</strong>
              </div>
              <div className="war-fort-hp-track"><i style={{ width: `${openedFort.garrisonPct}%` }} /></div>
              <div className="war-fort-hp-meta">
                <span>{t('alliance.warMap.hitCap', { pct: Math.round(openedFort.damageCapPct * 100) })}</span>
                {openedFort.defenseBonusPct > 0 && <span>{t('alliance.warMap.defenseBonus', { pct: openedFort.defenseBonusPct })}</span>}
              </div>
            </div>

            {/* Линия защитников с их HP */}
            <div className="war-defenders">
              <p className="war-mini-title">
                {t('alliance.warMap.defenders')}
                {openedFort.activeDefenders > 0 && <span className="war-def-bonus">🛡 +{openedFort.defenseBonusPct}%</span>}
              </p>
              {openedFort.defense?.length ? (
                <div className="war-defender-list">
                  {openedFort.defense.map((slot) => {
                    const ko = (slot.availableAt || 0) > now;
                    const pct = slot.maxHp ? Math.max(0, Math.round((slot.hp / slot.maxHp) * 100)) : 100;
                    return (
                      <div key={slot.userId} className={`war-defender ${ko ? 'is-ko' : ''}`}>
                        <span className="war-defender__name">{memberName(slot.userId)}</span>
                        {ko ? (
                          <span className="war-defender__ko">{t('alliance.warMap.defenderKo', { time: fortTimeLeft(slot.availableAt, now, t) })}</span>
                        ) : (
                          <div className="war-defender__hp">
                            <i style={{ width: `${pct}%` }} />
                            <b>{fmt(slot.hp ?? slot.maxHp ?? 0)}</b>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="war-defenders__npc">{t('alliance.warMap.npcGarrison')}</p>
              )}
            </div>

            {openedFort.throne && (
              <div className={`war-throne-rule ${openedFort.throneAccess?.unlocked ? 'is-open' : ''}`}>
                <span>{openedFort.throneAccess?.unlocked ? '🔓' : '🔒'}</span>
                <p><strong>{openedFort.throneAccess?.unlocked ? t('alliance.warMap.throneOpen') : t('alliance.warMap.throneLocked')}</strong><br />{t('alliance.warMap.throneHint')}</p>
              </div>
            )}

            {openedFort.state === 'shield' && (
              <p className="war-shield-timer">{t('alliance.warMap.shieldEndsPrefix')} <strong>{fortTimeLeft(openedFort.shieldEndsAt, now, t)}</strong>{t('alliance.warMap.shieldEndsSuffix')}</p>
            )}

            {openedFort.contributions?.length > 0 && (
              <div className="war-contribution-board">
                <p className="war-mini-title">{t('alliance.warMap.siegeContrib')}</p>
                {openedFort.contributions.slice(0, 3).map((row, index) => (
                  <div key={row.allianceId}><span>#{index + 1} {ownerName(row.allianceId)}</span><strong>{fmt(row.score)}</strong></div>
                ))}
              </div>
            )}

            {openedFort.isYours && openedFort.state === 'shield' && canManage && (
              <div className="war-defense-setup">
                <p className="war-mini-title">{t('alliance.warMap.defenseSetup')}</p>
                <div className="war-defense-slots">
                  {Array.from({ length: openedFort.defenseSlots }, (_, index) => (
                    <select
                      key={index}
                      className="intro-input"
                      value={defenseDraft[index] || ''}
                      onChange={(event) => {
                        const next = [...defenseDraft];
                        next[index] = event.target.value;
                        setDefenseDraft(next);
                      }}
                    >
                      <option value="">{t('alliance.warMap.emptySlot')}</option>
                      {(guild.members || []).map((member) => <option key={member.id} value={member.id}>{member.firstName} · ⚡{fmt(member.power)}</option>)}
                    </select>
                  ))}
                </div>
                <button type="button" className="btn-tiny" disabled={busy} onClick={saveDefense}>{t('alliance.warMap.saveFormation')}</button>
              </div>
            )}

            {assaultResult && (
              <div className={`war-assault-result ${assaultResult.won ? 'is-win' : 'is-loss'}`}>
                <strong>{assaultResult.won ? t('alliance.warMap.assaultWon', { dmg: fmt(assaultResult.damage) }) : t('alliance.warMap.assaultLost')}</strong>
                <span>
                  {t('alliance.war.opponent', { name: assaultResult.defenderName })}.
                  {assaultResult.won && assaultResult.defenderKo ? ` ${t('alliance.warMap.defenderKoNote')}` : ''}
                  {' '}{t('alliance.warMap.attemptsLeft', { n: assaultResult.attemptsLeft ?? myAtt.remaining })}
                </span>
              </div>
            )}

            {preparingFortId === openedFort.id && (
              <div className="siege-preparation">
                <div className="siege-preparation__head">
                  <div>
                    <span>{t('alliance.warMap.prepTitle')}</span>
                    <strong>{t('alliance.warMap.prepSquad')}</strong>
                  </div>
                  <button type="button" onClick={() => setPreparingFortId(null)} aria-label={t('alliance.warMap.prepClose')}>×</button>
                </div>
                <div className="siege-squad">
                  {siegeSquad.map((hero) => (
                    <div key={hero.uid} className="siege-squad__hero">
                      <img src={heroThumbSrc(hero.templateId)} alt="" />
                      <span>{hero.name}</span>
                      <small>{t('alliance.lvlShort', { n: hero.level })}</small>
                    </div>
                  ))}
                  {siegeSquad.length === 0 && <p>{t('alliance.warMap.prepNoSquad')}</p>}
                </div>
                <div className="siege-preparation__intel">
                  <span>{t('alliance.war.opponent', { name: openedFort.defense?.length ? t('alliance.warMap.prepDefenderLive') : t('alliance.warMap.prepDefenderNpc') })}</span>
                  <span>{t('alliance.warMap.prepReward', { pct: Math.round(openedFort.damageCapPct * 100) })}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-red siege-enter-battle"
                  disabled={busy || siegeSquad.length === 0}
                  onClick={() => { setPreparingFortId(null); attackFort(openedFort.id); }}
                >
                  {t('alliance.warMap.enterBattle')}
                </button>
              </div>
            )}

            {!openedFort.isYours && (
              <div className="war-attempts-row">
                <span>{t('alliance.warMap.siegeAttempts')}</span>
                <strong>{myAtt.remaining}/5</strong>
                {myAtt.nextAt && myAtt.remaining < 5 && <small>{t('alliance.warMap.attemptRegen', { time: fortTimeLeft(myAtt.nextAt, now, t) })}</small>}
              </div>
            )}

            <div className="war-fort-actions">
              <div className="war-fort-reward">
                <span>{t('alliance.warMap.controlReward')}</span>
                <strong>{Object.entries(openedFort.bonus || {}).map(([key, value]) => key === 'combatPct' ? t('alliance.warMap.bonusCombat', { value }) : t('alliance.warMap.bonusPerHour', { value, key })).join(' · ')}</strong>
              </div>
              {!openedFort.isYours && (
                <button
                  type="button"
                  className="btn btn-red war-assault-btn"
                  disabled={busy || openedFort.state === 'shield' || (openedFort.throne && !openedFort.throneAccess?.unlocked) || myAtt.remaining <= 0}
                  onClick={() => setPreparingFortId(openedFort.id)}
                >
                  {myAtt.remaining <= 0
                    ? (myAtt.nextAt ? t('alliance.warMap.noAttemptsRegen', { time: fortTimeLeft(myAtt.nextAt, now, t) }) : t('alliance.warMap.noAttempts'))
                    : t('alliance.warMap.prepareAssault')}
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {error && <p className="sheet-error">{error}</p>}
    </div>
  );
}

function AllianceMembersPanel({ userId, guild, isMagister, onUpdate, onLeave }) {
  const { t } = useI18n();
  async function setRole(targetUserId, role) {
    try {
      const data = await api('/api/alliance/role/set', { userId, targetUserId, role });
      onUpdate(data.alliance);
    } catch { /* ignore */ }
  }

  async function resolveApp(applicantId, accept) {
    try {
      const data = await api('/api/alliance/application/resolve', { userId, applicantId, accept });
      onUpdate(data.alliance);
    } catch { /* ignore */ }
  }

  async function handleLeave() {
    if (!window.confirm(t('alliance.members.leaveConfirm'))) return;
    try {
      await api('/api/guild/leave', { userId });
      onLeave();
    } catch { /* ignore */ }
  }

  return (
    <div className="guild-members-list">
      {guild.applications?.length > 0 && (
        <>
          <h4 className="section-title">{t('alliance.members.applications')}</h4>
          {guild.applications.map((a) => (
            <div key={a.userId} className="guild-member-row">
              <span className="guild-member-name">{t('alliance.members.applicant', { name: a.userName, n: a.lordLevel })}</span>
              <button type="button" className="btn-tiny" onClick={() => resolveApp(a.userId, true)}>✓</button>
              <button type="button" className="btn-tiny" onClick={() => resolveApp(a.userId, false)}>✗</button>
            </div>
          ))}
        </>
      )}

      <h4 className="section-title">{t('alliance.members.title')}</h4>
      {(guild.members || []).map((m, i) => (
        <div key={m.id} className={`guild-member-row ${ROLE_CLASS[m.role] || ''}`}>
          <span className="guild-member-rank">#{i + 1}</span>
          <span className={`alliance-member-avatar ${ROLE_CLASS[m.role] || ''}`}>{m.firstName?.[0] || '?'}</span>
          <div className="guild-member-info">
            <span className="guild-member-name">{m.roleLabel || m.role} {m.firstName}</span>
            <span className="cds-hint">{t('alliance.members.glory', { n: fmt(m.gloryDonated) })}</span>
          </div>
          <span className="guild-member-power"><ResourceIcon type="power" size="xs" /> {fmt(m.power)}</span>
          {isMagister && m.id !== guild.ownerId && (
            <select
              className="alliance-role-select"
              value={m.role}
              onChange={(ev) => setRole(m.id, ev.target.value)}
            >
              <option value="officer">{t('alliance.roles.officer')}</option>
              <option value="veteran">{t('alliance.roles.veteran')}</option>
              <option value="recruit">{t('alliance.roles.recruit')}</option>
            </select>
          )}
        </div>
      ))}

      <button type="button" className="btn btn-ghost" style={{ marginTop: 16 }} onClick={handleLeave}>
        {t('alliance.leave')}
      </button>
    </div>
  );
}

function AllianceScreen({
  userId,
  guild: initialGuild,
  heroes,
  battleTeam,
  squads,
  squadPowers,
  freeSquads,
  lordLevel,
  allianceGlory,
  onGuildUpdate,
  onLeave,
  onUserUpdate,
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState('overview');
  const [guild, setGuild] = useState(initialGuild);
  const [guildList, setGuildList] = useState([]);
  const [warBoard, setWarBoard] = useState([]);

  useEffect(() => { setGuild(initialGuild); }, [initialGuild]);

  useEffect(() => {
    api('/api/guild/list').then((d) => setGuildList(d.guilds || [])).catch(() => {});
    api('/api/alliance/war/leaderboard').then((d) => setWarBoard(d.wars || [])).catch(() => {});
  }, []);

  const myMember = guild.members?.find((m) => m.id === userId);
  const canManage = myMember && (myMember.role === 'magister' || myMember.role === 'officer');
  const isMagister = myMember?.role === 'magister';

  function updateGuild(g) {
    setGuild(g);
    onGuildUpdate(g);
  }

  return (
    <div className="tab-content alliance-tab">
      <AllianceOnboarding userId={userId} />
      <div className="alliance-header">
        <AllianceEmblem emblem={guild.emblem} size={52} />
        <div className="alliance-header-info">
          <h2 className="guild-header-name">
            [{guild.tag}] {guild.name}
            <span className="alliance-lvl-badge"> {t('alliance.lvlShort', { n: guild.level })}</span>
          </h2>
          <p className="guild-header-sub">
            {t('alliance.screen.headerSub', { count: guild.memberCount, max: guild.maxMembers, power: fmt(guild.totalPower), pct: guild.combatBonusPct || 0 })}
          </p>
        </div>
      </div>

      <div className="castle-inner-tabs alliance-tabs">
        {['overview', 'upgrade', 'siege', 'war', 'boss'].map((id) => (
          <button key={id} type="button" className={`cit-btn ${tab === id ? 'cit-active' : ''}`} onClick={() => setTab(id)}>
            <AllianceIcon src={ALLIANCE_TAB_ICONS[id]} className="alliance-tab-icon" />
            {t(`alliance.tabs.${id}`)}
          </button>
        ))}
      </div>

      {tab === 'upgrade' && (
        <AllianceHQPanel
          userId={userId}
          guild={guild}
          allianceGlory={allianceGlory}
          canManage={canManage}
          isMagister={isMagister}
          onUpdate={updateGuild}
          onUserUpdate={onUserUpdate}
        />
      )}
      {tab === 'siege' && (
        <AllianceWarPanel
          userId={userId}
          guild={guild}
          heroes={heroes}
          battleTeam={battleTeam}
          canManage={canManage}
          onUpdate={updateGuild}
          onUserUpdate={onUserUpdate}
          guildList={guildList}
          warBoard={warBoard}
          t={t}
        />
      )}
      {tab === 'war' && (
        <div className="alliance-war-soon">
          <div className="alliance-war-soon__badge">⚔️</div>
          <h3 className="alliance-war-soon__title">{t('alliance.warSoon.title')}</h3>
          <p className="alliance-war-soon__text">{t('alliance.warSoon.text')}</p>
        </div>
      )}
      {tab === 'boss' && (
        <AllianceBossPanel
          userId={userId}
          guild={guild}
          heroes={heroes}
          battleTeam={battleTeam}
          squads={squads}
          squadPowers={squadPowers}
          freeSquads={freeSquads}
          onAfterAttack={(g, u) => { updateGuild(g); if (u) onUserUpdate?.(u); }}
        />
      )}
      {tab === 'overview' && (
        <AllianceMembersPanel
          userId={userId}
          guild={guild}
          isMagister={isMagister}
          onUpdate={updateGuild}
          onLeave={onLeave}
        />
      )}
    </div>
  );
}

export default function AllianceTab({
  userId,
  heroes,
  battleTeam,
  squads,
  squadPowers,
  freeSquads,
  lordLevel,
  allianceGlory = 0,
  onUserUpdate,
}) {
  const { t } = useI18n();
  const [guild, setGuild] = useState(undefined);
  const [error, setError] = useState('');

  const loadGuild = useCallback(async () => {
    try {
      const data = await api(`/api/guild/mine/${userId}`);
      setGuild(data.guild);
    } catch (e) {
      setError(normalizeAppError(e));
      setGuild(null);
    }
  }, [userId]);

  useEffect(() => { loadGuild(); }, [loadGuild]);

  if (guild === undefined) {
    return <div className="tab-content"><p className="empty-text">{t('common.loading')}</p></div>;
  }

  if (!guild) {
    return (
      <AllianceBrowser
        userId={userId}
        lordLevel={lordLevel}
        onJoined={setGuild}
        onUserUpdate={onUserUpdate}
      />
    );
  }

  return (
    <>
      {error && <p className="sheet-error">{error}</p>}
      <AllianceScreen
        userId={userId}
        guild={guild}
        heroes={heroes}
        battleTeam={battleTeam}
        squads={squads}
        squadPowers={squadPowers}
        freeSquads={freeSquads}
        lordLevel={lordLevel}
        allianceGlory={allianceGlory}
        onGuildUpdate={setGuild}
        onLeave={() => setGuild(null)}
        onUserUpdate={onUserUpdate}
      />
    </>
  );
}
