import React, { useState, useEffect, useCallback, useMemo } from 'react';
import TabTitleRow from './TabTitleRow';
import ResourceIcon from './ResourceIcon';
import { AllianceEmblem, EmblemBuilder, EMBLEM_COLORS } from './AllianceEmblem';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { TAB_ICONS } from '../constants/tabIcons';

// Ранг-строка таблицы (RAID-стиль): место, эмблема+имя, участники, мощь,
// рейтинг, активность, кнопка. Полей power/rating/activity/language в
// /api/guild/list пока может не быть — показываем прочерк (graceful fallback).
function AllianceRow({ rank, guild: g, lordLevel, onJoin, t }) {
  const full = g.memberCount >= g.maxMembers;
  const locked = (g.minLordLevel || 1) > lordLevel;
  const byApp = g.joinMode === 'application';
  const power = g.totalPower != null ? fmt(g.totalPower) : '—';
  const rating = g.ratingPoints != null ? fmt(g.ratingPoints) : '—';
  const activity = g.activityStars != null ? g.activityStars : '—';
  return (
    <div className="alliance-table-row" data-testid="alliance-row">
      <span className="alliance-table-rank">{rank}</span>
      <span className="alliance-table-emblem"><AllianceEmblem emblem={g.emblem || { symbol: g.icon }} size={34} /></span>
      <span className="alliance-table-name">
        <b>[{g.tag || '???'}] {g.name}</b>
        <small>
          {t('alliance.lvlShort', { n: g.level || 1 })}
          {' · '}{g.language || t('alliance.info.unknown')}
        </small>
      </span>
      <span className="alliance-table-members">{g.memberCount}/{g.maxMembers}</span>
      <span className="alliance-table-power">{power}</span>
      <span className="alliance-table-rating">{rating}</span>
      <span className="alliance-table-activity">{activity}{activity !== '—' ? '★' : ''}</span>
      <button
        type="button"
        className="btn-tiny alliance-table-join"
        disabled={full || locked}
        onClick={() => onJoin(g.id)}
      >
        {full ? t('alliance.full') : locked ? t('alliance.lvlShort', { n: g.minLordLevel }) : byApp ? t('alliance.apply') : t('alliance.join')}
      </button>
    </div>
  );
}

// Поиск/вступление в альянс: вкладки «Вступить / Рейтинг / Заявки / Создать / Поиск».
export default function AllianceBrowser({ userId, lordLevel, onJoined, onUserUpdate }) {
  const { t } = useI18n();
  const [list, setList] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('join');
  const [query, setQuery] = useState('');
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

  // Быстрый вход: первый открытый альянс со свободным местом и подходящим уровнем.
  function handleQuickJoin() {
    const open = (list || []).find((g) => (
      g.joinMode !== 'application'
      && g.memberCount < g.maxMembers
      && (g.minLordLevel || 1) <= lordLevel
    ));
    if (open) handleJoin(open.id);
    else setError(t('alliance.browser.quickJoinNone'));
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

  // Видимый список по вкладке: open / рейтинг / по заявке / поиск.
  const visible = useMemo(() => {
    const all = list || [];
    const powerOf = (g) => g.ratingPoints ?? g.totalPower ?? 0;
    if (tab === 'join') return all.filter((g) => g.joinMode !== 'application');
    if (tab === 'apply') return all.filter((g) => g.joinMode === 'application');
    if (tab === 'rating') return [...all].sort((a, b) => powerOf(b) - powerOf(a) || (b.level || 1) - (a.level || 1));
    if (tab === 'search') {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      return all.filter((g) => g.name?.toLowerCase().includes(q) || g.tag?.toLowerCase().includes(q));
    }
    return all;
  }, [list, tab, query]);

  const TABS = ['join', 'rating', 'apply', 'create', 'search'];

  return (
    <div className="tab-content alliance-tab">
      <TabTitleRow titleImg={TAB_ICONS.guild} title={t('alliance.title')} helpId="tabs.guild" />
      <p className="altar-desc">{t('alliance.subtitle')}</p>

      {error && <p className="sheet-error">{error}</p>}
      {info && <p className="alliance-info-msg">{info}</p>}

      <div className="alliance-browser-nav" role="tablist">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`cit-btn ${tab === id ? 'cit-active' : ''}`}
            onClick={() => setTab(id)}
          >
            {t(`alliance.browser.tab.${id}`)}
          </button>
        ))}
      </div>

      {tab === 'search' && (
        <input
          className="intro-input alliance-search-input"
          placeholder={t('alliance.browser.searchPh')}
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
        />
      )}

      {tab === 'join' && (
        <button type="button" className="btn btn-gold alliance-quick-join" onClick={handleQuickJoin}>
          {t('alliance.browser.quickJoin')}
        </button>
      )}

      {tab === 'create' ? (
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
            <button type="button" className="btn btn-gold" onClick={handleCreate}>
              {t('alliance.browser.createBtn')}
              {!canFreeCreate && (
                <span className="alliance-create-cost">
                  {' · '}{createCost}<ResourceIcon type="crystals" size="xs" />
                </span>
              )}
              {canFreeCreate && <span className="alliance-create-cost">{t('alliance.browser.freeCreate', { n: freeLevel })}</span>}
            </button>
          </div>
        </div>
      ) : loading ? (
        <p className="empty-text">{t('common.loading')}</p>
      ) : visible.length === 0 ? (
        <p className="empty-text">{tab === 'search' ? t('alliance.browser.emptySearch') : t('alliance.browser.empty')}</p>
      ) : (
        <div className="alliance-table" data-testid="alliance-table">
          <div className="alliance-table-row alliance-table-row--head">
            <span className="alliance-table-rank">{t('alliance.browser.colRank')}</span>
            <span className="alliance-table-emblem" />
            <span className="alliance-table-name">{t('alliance.browser.colAlliance')}</span>
            <span className="alliance-table-members">{t('alliance.browser.colMembers')}</span>
            <span className="alliance-table-power">{t('alliance.browser.colPower')}</span>
            <span className="alliance-table-rating">{t('alliance.browser.colRating')}</span>
            <span className="alliance-table-activity">{t('alliance.browser.colActivity')}</span>
            <span />
          </div>
          {visible.map((g, i) => (
            <AllianceRow key={g.id} rank={i + 1} guild={g} lordLevel={lordLevel} onJoin={handleJoin} t={t} />
          ))}
        </div>
      )}
    </div>
  );
}
