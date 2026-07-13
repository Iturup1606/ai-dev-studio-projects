import React, { useState, useEffect, useCallback, useMemo } from 'react';
import TabTitleRow from '../components/TabTitleRow';
import ResourceIcon from '../components/ResourceIcon';
import ResourceRewardLine from '../components/ResourceRewardLine';
import HeroCard from '../components/HeroCard';
import AllianceOnboarding from '../components/AllianceOnboarding';
import AllianceChatPanel from '../components/AllianceChatPanel';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { allianceAsset } from '../utils/imageAssets';
import { TAB_ICONS } from '../constants/tabIcons';

/** Alliance art image with emoji fallback. */
function AllianceImg({ src, emoji, cls }) {
  if (!src) return <>{emoji}</>;
  return (
    <img
      className={cls}
      src={src}
      alt=""
      aria-hidden
      onError={(e) => { e.currentTarget.replaceWith(document.createTextNode(emoji)); }}
    />
  );
}

function AllianceTabIcon({ tabKey, emoji }) {
  return <AllianceImg src={allianceAsset('tabs', tabKey)} emoji={emoji} cls="alliance-tab-icon" />;
}

// Backend building/tech ids → visual-catalog keys.
const ALLIANCE_BUILDING_KEY = {
  council_hall: 'council', barracks: 'barracks', treasury: 'treasury', academy: 'academy',
};
const ALLIANCE_TECH_KEY = {
  war_drill: 'warDrill', harvest_rite: 'harvestRite', forge_pact: 'forgePact',
  glory_banner: 'gloryBanner', war_horn: 'warHorn',
};

const SHIELD_SHAPES = ['kite', 'heater', 'round', 'wing'];
const EMBLEM_SYMBOLS = ['🐉', '⚔️', '🛡️', '👑', '🔥', '⚡', '💀', '🦅', '🌙', '🗡️', '🐺', '☠️'];
const EMBLEM_COLORS = ['#8b1a1a', '#1a3a6b', '#1a5c3a', '#5c3a1a', '#3a1a5c', '#8b6914', '#2a2a2a', '#6b1a4a'];

const ROLE_CLASS = {
  magister: 'alliance-role--magister',
  officer: 'alliance-role--officer',
  veteran: 'alliance-role--veteran',
  recruit: 'alliance-role--recruit',
};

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
  const e = emblem || { shield: 'kite', symbol: '🛡️', color: EMBLEM_COLORS[0] };
  return (
    <div className="alliance-emblem-builder">
      <div className="alliance-emblem-preview">
        <AllianceEmblem emblem={e} size={64} />
      </div>
      <p className="cds-hint">Форма щита</p>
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
      <p className="cds-hint">Символ</p>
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
      <p className="cds-hint">Цвет</p>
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
        setInfo(data.message || 'Заявка отправлена');
        return;
      }
      onJoined(data.guild);
    } catch (e) {
      setError(normalizeAppError(e));
    }
  }

  async function handleCreate() {
    if (!name.trim()) {
      setError('Введи название альянса');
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
          {canFreeCreate && <span className="alliance-create-cost"> · бесплатно (ур. {freeLevel}+)</span>}
        </button>
      ) : (
        <div className="guild-create-box alliance-create-box">
          <EmblemBuilder emblem={emblem} onChange={setEmblem} />
          <input
            className="intro-input"
            style={{ marginTop: 10 }}
            placeholder="Название альянса…"
            maxLength={24}
            value={name}
            onChange={(ev) => setName(ev.target.value)}
          />
          <input
            className="intro-input"
            style={{ marginTop: 8 }}
            placeholder="Тег [ABC] (2–4 символа)"
            maxLength={4}
            value={tag}
            onChange={(ev) => setTag(ev.target.value.toUpperCase())}
          />
          <div className="alliance-join-mode" style={{ marginTop: 10 }}>
            <label className="cds-hint">Режим вступления</label>
            <select className="intro-input" value={joinMode} onChange={(ev) => setJoinMode(ev.target.value)}>
              <option value="open">Свободное вступление</option>
              <option value="application">По заявке</option>
            </select>
          </div>
          <div className="summon-buttons" style={{ marginTop: 10 }}>
            <button type="button" className="btn btn-gold" onClick={handleCreate}>Создать</button>
            <button type="button" className="btn btn-ghost" onClick={() => setCreating(false)}>Отмена</button>
          </div>
        </div>
      )}

      <h4 className="section-title">Существующие альянсы</h4>
      {loading ? (
        <p className="empty-text">Загрузка…</p>
      ) : list?.length === 0 ? (
        <p className="empty-text">Пока нет альянсов — создай первый!</p>
      ) : (
        <div className="guild-list">
          {list?.map((g) => (
            <div key={g.id} className="guild-list-row">
              <AllianceEmblem emblem={g.emblem || { symbol: g.icon }} size={40} />
              <div className="guild-list-info">
                <p className="guild-list-name">
                  [{g.tag || '???'}] {g.name}
                  <span className="alliance-lvl-badge"> ур.{g.level || 1}</span>
                </p>
                <p className="guild-list-sub">
                  {g.memberCount}/{g.maxMembers} · мин. ур. {g.minLordLevel || 1}
                  {g.joinMode === 'application' ? ' · по заявке' : ''}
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

function AllianceBossPanel({ userId, guild, heroes, battleTeam, onAfterAttack }) {
  const [fighting, setFighting] = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const [error, setError] = useState('');
  const teamSet = useMemo(() => new Set(battleTeam || []), [battleTeam]);

  async function handleAttack() {
    if (!battleTeam.length) {
      setError('Собери боевой отряд во вкладке «Герои»');
      return;
    }
    setFighting(true);
    setError('');
    try {
      const data = await api('/api/guild/boss/attack', { userId });
      setLastResult({
        damageDealt: data.damageDealt,
        defeated: data.defeated,
        rewardAll: data.rewardAll,
        reward: data.reward,
        bossChestDrop: data.bossChestDrop,
      });
      if (data.user) onAfterAttack(data.guild, data.user);
      else onAfterAttack(data.guild);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setFighting(false);
  }

  const boss = guild.boss;
  if (!boss) return <p className="empty-text">Босс недоступен</p>;
  const hpPct = Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100));

  return (
    <div className="guild-boss-wrap">
      <div className="guild-boss-card">
        {allianceAsset('boss', 'art') ? (
          <img
            className="guild-boss-art"
            src={allianceAsset('boss', 'art')}
            alt=""
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        ) : (
          <div className="guild-boss-icon">{boss.icon}</div>
        )}
        <p className="guild-boss-name">{boss.name}</p>
        <p className="guild-boss-lvl">Босс альянса, уровень {boss.level}</p>
        <div className="guild-boss-skills">
          {(boss.skills && boss.skills.length
            ? boss.skills.map((s) => ({ key: `skill${s.id.charAt(0).toUpperCase()}${s.id.slice(1)}`, label: s.name, desc: s.desc }))
            : [['skillRage', 'Ярость'], ['skillCleave', 'Рассечение'], ['skillChains', 'Цепи'], ['skillHeart', 'Сердце']].map(([key, label]) => ({ key, label, desc: '' }))
          ).map(({ key, label, desc }) => {
            const src = allianceAsset('boss', key);
            const title = desc ? `${label} — ${desc}` : label;
            return src ? <img key={key} className="guild-boss-skill" src={src} alt={label} title={title} /> : null;
          })}
        </div>
        <div className="guild-boss-hp-track">
          <div className="guild-boss-hp-fill" style={{ width: `${hpPct}%` }} />
        </div>
        <p className="guild-boss-hp-text">{fmt(boss.hp)} / {fmt(boss.maxHp)} HP</p>
        {boss.rewards && (
          <p className="guild-boss-rewards">
            Награда за победу: +{fmt(boss.rewards.gold)}<ResourceIcon type="gold" size="xs" />
            {' '}+{fmt(boss.rewards.crystals)}<ResourceIcon type="crystals" size="xs" />
            {' '}+{fmt(boss.rewards.bloodRubies)}<ResourceIcon type="bloodRubies" size="xs" />
            {boss.rewards.chest ? ` · ${boss.rewards.chest}` : ''}
          </p>
        )}
      </div>

      {boss.damageLog && boss.damageLog.length > 0 && (
        <div className="guild-boss-damage-log">
          <p className="guild-boss-damage-title">Топ по урону</p>
          {boss.damageLog.map((row, i) => (
            <div key={row.userId} className="guild-boss-damage-row">
              <span className="guild-boss-damage-rank">{i + 1}</span>
              <span className="guild-boss-damage-name">{row.name}</span>
              <span className="guild-boss-damage-val">{fmt(row.damage)}</span>
            </div>
          ))}
        </div>
      )}

      {lastResult && (
        <div className={`guild-attack-result ${lastResult.defeated ? 'guild-attack-win' : ''}`}>
          <p>Урон по боссу: <b>{fmt(lastResult.damageDealt)}</b></p>
          <p className="guild-attack-reward">
            <ResourceRewardLine reward={lastResult.reward} fmt={fmt} iconSize="xs" showPlus />
          </p>
          {lastResult.defeated && (
            <p className="guild-attack-defeat-msg">
              Босс повержен! Весь альянс: +{fmt(lastResult.rewardAll.gold)}
              <ResourceIcon type="gold" size="xs" />
            </p>
          )}
        </div>
      )}

      {error && <p className="sheet-error">{error}</p>}
      <div className="heroes-grid">
        {heroes.map((h) => (
          <HeroCard key={h.uid} hero={h} selected={teamSet.has(h.uid)} onClick={() => {}} />
        ))}
      </div>
      <button type="button" className="btn btn-red" style={{ marginTop: 10 }} disabled={!battleTeam.length || fighting} onClick={handleAttack}>
        {fighting ? 'Бой…' : '🐉 Атаковать босса'}
      </button>
    </div>
  );
}

function AllianceHQPanel({ userId, guild, allianceGlory, canManage, isMagister, onUpdate, onUserUpdate }) {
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

  const buildings = config?.buildings || {};
  const techTree = config?.techTree || [];

  return (
    <div className="alliance-hq">
      <div className="alliance-hq-art">
        <div className="alliance-hq-flags" style={{ '--alliance-color': guild.emblem?.color || '#8b1a1a' }}>
          <AllianceEmblem emblem={guild.emblem} size={72} />
          <p className="alliance-hq-caption">Штаб-крепость [{guild.tag}]</p>
        </div>
      </div>

      <div className="alliance-xp-bar">
        <div className="alliance-xp-fill" style={{ width: `${xpPct}%` }} />
        <span>Ур. {guild.level} · {fmt(guild.gloryXp)}/{fmt(guild.gloryXpNext)} славы</span>
      </div>

      <div className="alliance-contrib-row">
        <span>📊 Твоя слава: <b>{fmt(allianceGlory)}</b></span>
        <input
          className="intro-input alliance-donate-input"
          type="number"
          min={1}
          placeholder="Сумма"
          value={donateAmt}
          onChange={(ev) => setDonateAmt(ev.target.value)}
        />
        <button type="button" className="btn btn-gold btn-tiny" disabled={busy} onClick={donateGlory}>Пожертвовать</button>
        <button type="button" className="btn btn-ghost btn-tiny" disabled={busy} onClick={helpAll}><AllianceImg src={allianceAsset('actionHelp')} emoji="🤝" cls="alliance-btn-icon" /> Помочь всем</button>
      </div>

      {guild.chests?.length > 0 && (
        <div className="alliance-chests">
          <h4 className="section-title"><AllianceImg src={allianceAsset('rewardChest')} emoji="🎁" cls="alliance-section-icon" /> Сундуки альянса</h4>
          {guild.chests.map((c) => (
            <AllianceChestRow key={c.id} chest={c} userId={userId} onClaim={(a, u) => { onUpdate(a); onUserUpdate?.(u); }} />
          ))}
        </div>
      )}

      {isMagister && (
        <div className="alliance-settings">
          <h4 className="section-title">👑 Настройки альянса</h4>
          <EmblemBuilder emblem={settings.emblem} onChange={(e) => setSettings({ ...settings, emblem: e })} />
          <input
            className="intro-input"
            style={{ marginTop: 8 }}
            placeholder="Тег"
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
            <option value="open">Свободное вступление</option>
            <option value="application">По заявке</option>
          </select>
          <input
            className="intro-input"
            style={{ marginTop: 8 }}
            type="number"
            min={1}
            max={50}
            placeholder="Мин. уровень Лорда"
            value={settings.minLordLevel}
            onChange={(ev) => setSettings({ ...settings, minLordLevel: parseInt(ev.target.value, 10) || 1 })}
          />
          <button type="button" className="btn btn-gold btn-tiny" style={{ marginTop: 8 }} disabled={busy} onClick={saveSettings}>
            Сохранить
          </button>
        </div>
      )}

      <h4 className="section-title">🏛️ Постройки штаба</h4>
      <div className="alliance-buildings-grid">
        {Object.values(buildings).map((b) => {
          const lvl = guild.buildings?.[b.id] || 1;
          return (
            <div key={b.id} className="alliance-building-card">
              <span className="alliance-building-icon"><AllianceImg src={allianceAsset('buildings', ALLIANCE_BUILDING_KEY[b.id])} emoji={b.icon} cls="alliance-building-icon-img" /></span>
              <p className="alliance-building-name">{b.name}</p>
              <p className="alliance-building-lvl">Ур. {lvl}/{b.maxLevel}</p>
              {canManage && lvl < b.maxLevel && (
                <button type="button" className="btn-tiny" disabled={busy} onClick={() => upgradeBuilding(b.id)}>
                  Улучшить
                </button>
              )}
            </div>
          );
        })}
      </div>

      <h4 className="section-title">🔬 Технологии</h4>
      <div className="alliance-tech-list">
        {techTree.map((t) => {
          const lvl = guild.tech?.[t.id] || 0;
          return (
            <div key={t.id} className="alliance-tech-row">
              <span><AllianceImg src={allianceAsset('tech', ALLIANCE_TECH_KEY[t.id])} emoji={t.icon} cls="alliance-tech-icon-img" /> {t.name}</span>
              <span>{lvl}/{t.maxLevel}</span>
              {canManage && lvl < t.maxLevel && (
                <button type="button" className="btn-tiny" disabled={busy} onClick={() => upgradeTech(t.id)}>+</button>
              )}
            </div>
          );
        })}
      </div>

      <h4 className="section-title"><AllianceImg src={allianceAsset('treasuryVault')} emoji="🏦" cls="alliance-section-icon" /> Казна · +{guild.combatBonusPct || 0}% к бою</h4>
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
        {[['gold', 'Золото'], ['wood', 'Дерево'], ['stone', 'Камень'], ['iron', 'Железо']].map(([k, label]) => (
          <input
            key={k}
            className="intro-input"
            type="number"
            min={0}
            placeholder={label}
            value={treasury[k] || ''}
            onChange={(ev) => setTreasury({ ...treasury, [k]: parseInt(ev.target.value, 10) || 0 })}
          />
        ))}
        <button type="button" className="btn btn-gold btn-tiny" disabled={busy} onClick={donateResources}>В казну</button>
      </div>

      {error && <p className="sheet-error">{error}</p>}
    </div>
  );
}

function AllianceChestRow({ chest, userId, onClaim }) {
  const [busy, setBusy] = useState(false);
  async function claim() {
    setBusy(true);
    try {
      const data = await api('/api/alliance/chest/claim', { userId, chestId: chest.id });
      onClaim(data.alliance, data.user);
    } catch { /* ignore */ }
    setBusy(false);
  }
  const rewards = Object.entries(chest.rewards || {}).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(', ');
  return (
    <div className="alliance-chest-row">
      <span>🎁 {chest.reason}</span>
      <span className="cds-hint">{rewards}</span>
      <button type="button" className="btn-tiny" disabled={busy} onClick={claim}>Забрать</button>
    </div>
  );
}

function AllianceWarPanel({ userId, guild, canManage, onUpdate, guildList, warBoard = [], t }) {
  const [forts, setForts] = useState([]);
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

  useEffect(() => { loadForts(); }, [loadForts]);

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

  return (
    <div className="alliance-war">
      <h4 className="section-title">🏰 Крепости (асинхронный захват)</h4>
      <div className="alliance-forts-grid">
        {forts.map((f) => (
          <div key={f.id} className={`alliance-fort-card ${f.isYours ? 'alliance-fort-yours' : ''}`}>
            <span className="alliance-fort-icon">{f.icon}</span>
            <p className="alliance-fort-name">{f.name}</p>
            <div className="guild-boss-hp-track" style={{ height: 6 }}>
              <div className="guild-boss-hp-fill" style={{ width: `${f.garrisonPct}%` }} />
            </div>
            {f.underAttack && <p className="cds-hint">⚔️ Осада</p>}
            {canManage && !f.isYours && (
              <button type="button" className="btn-tiny" disabled={busy} onClick={() => attackFort(f.id)}>Атака</button>
            )}
          </div>
        ))}
      </div>

      <h4 className="section-title">⚔️ {t?.('alliance.tabs.war') || 'Война'}</h4>
      {warBoard.length > 0 && (
        <div className="alliance-war-board">
          {warBoard.slice(0, 5).map((w) => (
            <div key={w.warId} className="alliance-war-board-row">
              <span>[{w.tag}] {w.name}</span>
              <span>{fmt(w.points)} pts</span>
            </div>
          ))}
        </div>
      )}
      {war ? (
        <div className="alliance-war-active">
          <p>Противник: {war.attackerId === guild.id ? war.defenderId : war.attackerId}</p>
          <p>Очки: {fmt(war.points?.[guild.id] || 0)}</p>
          <p className="cds-hint">До конца: {new Date(war.endsAt).toLocaleString()}</p>
          <select className="intro-input" value={raidTarget} onChange={(ev) => setRaidTarget(ev.target.value)}>
            <option value="">Цель рейда…</option>
            {warTargets.map((t) => (
              <option key={t.id} value={t.id}>{t.firstName} · ⚡{fmt(t.power)}</option>
            ))}
          </select>
          <button type="button" className="btn btn-red btn-tiny" disabled={busy || !raidTarget} onClick={raid}>Рейд</button>
          {lastRaid && (
            <p className="alliance-info-msg">
              {lastRaid.won ? 'Победа' : 'Поражение'} · +{lastRaid.warPoints} очков войны
            </p>
          )}
        </div>
      ) : canManage ? (
        <div className="alliance-war-declare">
          <select className="intro-input" value={targetWar} onChange={(ev) => setTargetWar(ev.target.value)}>
            <option value="">Выбери альянс…</option>
            {enemies.map((g) => (
              <option key={g.id} value={g.id}>[{g.tag}] {g.name}</option>
            ))}
          </select>
          <button type="button" className="btn btn-red btn-tiny" disabled={busy || !targetWar} onClick={declareWar}>
            Объявить войну
          </button>
        </div>
      ) : (
        <p className="empty-text">Нет активной войны</p>
      )}

      {error && <p className="sheet-error">{error}</p>}
    </div>
  );
}

function AllianceMembersPanel({ userId, guild, isMagister, onUpdate, onLeave }) {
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
    if (!window.confirm('Покинуть альянс?')) return;
    try {
      await api('/api/guild/leave', { userId });
      onLeave();
    } catch { /* ignore */ }
  }

  return (
    <div className="guild-members-list">
      {guild.applications?.length > 0 && (
        <>
          <h4 className="section-title">📋 Заявки</h4>
          {guild.applications.map((a) => (
            <div key={a.userId} className="guild-member-row">
              <span className="guild-member-name">{a.userName} (ур. {a.lordLevel})</span>
              <button type="button" className="btn-tiny" onClick={() => resolveApp(a.userId, true)}>✓</button>
              <button type="button" className="btn-tiny" onClick={() => resolveApp(a.userId, false)}>✗</button>
            </div>
          ))}
        </>
      )}

      <h4 className="section-title">👥 Участники</h4>
      {guild.members.map((m, i) => (
        <div key={m.id} className={`guild-member-row ${ROLE_CLASS[m.role] || ''}`}>
          <span className="guild-member-rank">#{i + 1}</span>
          <span className={`alliance-member-avatar ${ROLE_CLASS[m.role] || ''}`}>{m.firstName?.[0] || '?'}</span>
          <div className="guild-member-info">
            <span className="guild-member-name">{m.roleLabel || m.role} {m.firstName}</span>
            <span className="cds-hint">слава: {fmt(m.gloryDonated)}</span>
          </div>
          <span className="guild-member-power"><ResourceIcon type="power" size="xs" /> {fmt(m.power)}</span>
          {isMagister && m.id !== guild.ownerId && (
            <select
              className="alliance-role-select"
              value={m.role}
              onChange={(ev) => setRole(m.id, ev.target.value)}
            >
              <option value="officer">Офицер</option>
              <option value="veteran">Ветеран</option>
              <option value="recruit">Рекрут</option>
            </select>
          )}
        </div>
      ))}

      <button type="button" className="btn btn-ghost" style={{ marginTop: 16 }} onClick={handleLeave}>
        Покинуть альянс
      </button>
    </div>
  );
}

function AllianceScreen({
  userId,
  guild: initialGuild,
  heroes,
  battleTeam,
  lordLevel,
  allianceGlory,
  onGuildUpdate,
  onLeave,
  onUserUpdate,
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState('hq');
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
            <span className="alliance-lvl-badge"> ур.{guild.level}</span>
          </h2>
          <p className="guild-header-sub">
            👥 {guild.memberCount}/{guild.maxMembers} · ⚔️ {fmt(guild.totalPower)} · +{guild.combatBonusPct || 0}% бой
          </p>
        </div>
      </div>

      <div className="castle-inner-tabs alliance-tabs">
        <button type="button" className={`cit-btn ${tab === 'hq' ? 'cit-active' : ''}`} onClick={() => setTab('hq')}><AllianceTabIcon tabKey="hq" emoji="🏛️" /> {t('alliance.tabs.hq')}</button>
        <button type="button" className={`cit-btn ${tab === 'war' ? 'cit-active' : ''}`} onClick={() => setTab('war')}><AllianceTabIcon tabKey="war" emoji="⚔️" /> {t('alliance.tabs.war')}</button>
        <button type="button" className={`cit-btn ${tab === 'boss' ? 'cit-active' : ''}`} onClick={() => setTab('boss')}><AllianceTabIcon tabKey="boss" emoji="🐉" /> {t('alliance.tabs.boss')}</button>
        <button type="button" className={`cit-btn ${tab === 'chat' ? 'cit-active' : ''}`} onClick={() => setTab('chat')}><AllianceTabIcon tabKey="chat" emoji="💬" /> {t('alliance.tabs.chat')}</button>
        <button type="button" className={`cit-btn ${tab === 'members' ? 'cit-active' : ''}`} onClick={() => setTab('members')}><AllianceTabIcon tabKey="members" emoji="👥" /> {t('alliance.tabs.members')}</button>
      </div>

      {tab === 'hq' && (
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
      {tab === 'war' && (
        <AllianceWarPanel
          userId={userId}
          guild={guild}
          canManage={canManage}
          onUpdate={updateGuild}
          guildList={guildList}
          warBoard={warBoard}
          t={t}
        />
      )}
      {tab === 'chat' && (
        <AllianceChatPanel userId={userId} />
      )}
      {tab === 'boss' && (
        <AllianceBossPanel
          userId={userId}
          guild={guild}
          heroes={heroes}
          battleTeam={battleTeam}
          onAfterAttack={(g, u) => { updateGuild(g); if (u) onUserUpdate?.(u); }}
        />
      )}
      {tab === 'members' && (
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
  lordLevel,
  allianceGlory = 0,
  onUserUpdate,
}) {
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
    return <div className="tab-content"><p className="empty-text">Загрузка…</p></div>;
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
        lordLevel={lordLevel}
        allianceGlory={allianceGlory}
        onGuildUpdate={setGuild}
        onLeave={() => setGuild(null)}
        onUserUpdate={onUserUpdate}
      />
    </>
  );
}
