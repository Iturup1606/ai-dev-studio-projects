import React, { useState, useEffect, useCallback, useMemo } from 'react';
import ResourceIcon from './ResourceIcon';
import { AllianceEmblem } from './AllianceEmblem';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { allianceBgV3, allianceCustomBg, allianceIcon, allianceEmblemArt, ALLIANCE_EMBLEMS, EMBLEM_TINTS } from '../utils/allianceAssetsV3';
import { BLANK_KEY } from './AllianceStage';
import { BROWSER, box } from './allianceLayoutV3';
import useStageEditor from './useStageEditor';
import './AllianceStage.css';
import './AllianceBrowser.css';

/**
 * Экраны альянса ДО вступления (пакет alliance-complete-pack, 1.9.31).
 *
 * Ровно три вкладки: «Найти альянс», «Мои заявки», «Создать». Отдельного поиска
 * нет — он внутри «Найти», рейтинга здесь тоже нет: рейтинги живут в общей
 * вкладке рейтингов игры (прямое требование пакета).
 *
 * У каждого экрана свой полноэкранный фон, и он работает как СЕТКА: на картинке
 * нарисованы пустые рамки, а поля, карточки и кнопки садятся в них по
 * координатам из allianceLayoutV3.
 */

const TABS = ['find', 'applications', 'create'];
const LANGS = ['any', 'ru', 'en', 'zh'];
const SLOTS = ['any', 'free'];
const JOIN_FILTER = ['any', 'open', 'application'];

/** Карточка альянса в списке поиска. Слава — главная, мощь — второстепенная. */
function AllianceCard({ guild: g, lordLevel, onOpen, t }) {
  const full = g.memberCount >= g.maxMembers;
  const locked = (g.minLordLevel || 1) > lordLevel;
  return (
    <button type="button" className="al-br__card" onClick={() => onOpen(g)}>
      <span className="al-br__card-emblem"><AllianceEmblem emblem={g.emblem} size={54} /></span>
      <span className="al-br__card-body">
        <b className="al-br__card-name">[{g.tag || '—'}] {g.name}</b>
        <span className="al-br__card-line">
          {t('alliance.lvlShort', { n: g.level || 1 })}
          {' · '}{String(g.language || 'en').toUpperCase()}
          {' · '}<img src={allianceIcon('members-count')} alt="" aria-hidden />{g.memberCount}/{g.maxMembers}
        </span>
        <span className="al-br__card-line al-br__card-line--stats">
          <b className="al-br__glory">
            <img src={allianceIcon('glory')} alt="" aria-hidden />{fmt(g.glory || 0)}
          </b>
          <em className="al-br__power">
            <img src={allianceIcon('power')} alt="" aria-hidden />{fmt(g.totalPower || 0)}
          </em>
          <em className="al-br__activity">
            <img src={allianceIcon('alliance-tasks')} alt="" aria-hidden />{g.activityStars || 0}
          </em>
        </span>
      </span>
      <span className={`al-br__card-mode${g.joinMode === 'application' ? ' is-app' : ''}`}>
        <img src={allianceIcon(g.joinMode === 'application' ? 'join-application' : 'open-join')} alt="" aria-hidden />
        {full ? t('alliance.full') : locked ? t('alliance.lvlShort', { n: g.minLordLevel }) : t(g.joinMode === 'application' ? 'alliance.apply' : 'alliance.join')}
      </span>
    </button>
  );
}

/** Подробная карточка перед вступлением: пакет требует её отдельным шагом. */
function AllianceDetails({ guild: g, lordLevel, busy, onJoin, onClose, t }) {
  const full = g.memberCount >= g.maxMembers;
  const locked = (g.minLordLevel || 1) > lordLevel;
  const byApp = g.joinMode === 'application';
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet al-br__details" onClick={(e) => e.stopPropagation()}>
        <div className="al-br__details-head">
          <AllianceEmblem emblem={g.emblem} size={72} />
          <div>
            <b>[{g.tag || '—'}] {g.name}</b>
            <p>{t('alliance.lvlShort', { n: g.level || 1 })} · {String(g.language || 'en').toUpperCase()}</p>
          </div>
        </div>
        <dl className="al-br__details-grid">
          <div><dt>{t('alliance.overview.glory')}</dt><dd>{fmt(g.glory || 0)}</dd></div>
          <div><dt>{t('alliance.overview.power')}</dt><dd>{fmt(g.totalPower || 0)}</dd></div>
          <div><dt>{t('alliance.overview.members')}</dt><dd>{g.memberCount} / {g.maxMembers}</dd></div>
          <div><dt>{t('alliance.browser.minLevel')}</dt><dd>{g.minLordLevel || 1}</dd></div>
          <div><dt>{t('alliance.browser.activity')}</dt><dd>{g.activityStars || 0}</dd></div>
          <div><dt>{t('alliance.browser.joinMode')}</dt><dd>{t(byApp ? 'alliance.browser.joinApp' : 'alliance.browser.joinOpen')}</dd></div>
        </dl>
        <div className="al-br__details-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button
            type="button"
            className="btn btn-gold"
            disabled={full || locked || busy}
            onClick={() => onJoin(g.id)}
          >
            {full ? t('alliance.full') : locked ? t('alliance.lvlShort', { n: g.minLordLevel }) : t(byApp ? 'alliance.apply' : 'alliance.join')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AllianceBrowser({ userId, lordLevel, onJoined, onUserUpdate, onHome }) {
  const { t } = useI18n();
  const [screen, setScreen] = useState('find');
  const [list, setList] = useState(null);
  const [apps, setApps] = useState(null);
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [details, setDetails] = useState(null);
  // «Пустой фон»: тот же переключатель, что и внутри альянса.
  const [blank, setBlank] = useState(() => localStorage.getItem(BLANK_KEY) === '1');

  // Поиск и фильтры «Найти альянс».
  const [query, setQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [lang, setLang] = useState('any');
  const [slots, setSlots] = useState('any');
  const [joinType, setJoinType] = useState('any');

  // Форма «Создать».
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [art, setArt] = useState(ALLIANCE_EMBLEMS[0]);
  const [tint, setTint] = useState('crimson');
  const [createLang, setCreateLang] = useState('en');
  const [joinMode, setJoinMode] = useState('open');

  const L = BROWSER[screen];
  // Правка раскладки работает и ДО вступления (просьба владельца: «добавь
  // кнопку правки в окно вступления клана»).
  const editor = useStageEditor(screen);
  const [copied, setCopied] = useState('');
  const at = (key, rect) => editor.styleFor(`${screen}.${key}`, box(rect));

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const [listData, cfg] = await Promise.all([api('/api/guild/list'), api('/api/alliance/config')]);
      setList(listData.guilds || []);
      setConfig(cfg);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setLoading(false);
  }, []);

  const loadApps = useCallback(async () => {
    try {
      const data = await api(`/api/guild/applications/${userId}`);
      setApps(data.applications || []);
    } catch (e) {
      setError(normalizeAppError(e));
      setApps([]);
    }
  }, [userId]);

  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => { if (screen === 'applications') loadApps(); }, [screen, loadApps]);

  async function handleJoin(guildId) {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      const data = await api('/api/guild/join', { userId, guildId });
      if (data.pending) {
        setDetails(null);
        setInfo(data.message || t('alliance.browser.applied'));
        setScreen('applications');
        loadApps();
        return;
      }
      onJoined(data.guild);
    } catch (e) {
      setError(normalizeAppError(e));
    } finally {
      setBusy(false);
    }
  }

  async function cancelApplication(guildId) {
    setBusy(true);
    setError('');
    try {
      await api('/api/guild/application/cancel', { userId, guildId });
      loadApps();
    } catch (e) {
      setError(normalizeAppError(e));
    } finally {
      setBusy(false);
    }
  }

  const nameError = useMemo(() => {
    const v = name.trim();
    if (!v) return t('alliance.browser.needName');
    if (v.length < 3) return t('alliance.browser.nameShort');
    if ((list || []).some((g) => g.name?.toLowerCase() === v.toLowerCase())) return t('alliance.browser.nameTaken');
    return '';
  }, [name, list, t]);

  const tagError = useMemo(() => {
    const v = tag.trim();
    if (!v) return '';
    if (!/^[A-Z]{2,4}$/.test(v)) return t('alliance.browser.tagFormat');
    if ((list || []).some((g) => g.tag === v)) return t('alliance.browser.tagTaken');
    return '';
  }, [tag, list, t]);

  async function handleCreate() {
    if (nameError || tagError) { setError(nameError || tagError); return; }
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/guild/create', {
        userId,
        name: name.trim(),
        tag: tag.trim() || undefined,
        emblem: { art, tint },
        joinMode,
      });
      // Язык — отдельной настройкой: создание его не принимает, а альянс без
      // языка не попадает в фильтры поиска.
      if (createLang) {
        try { await api('/api/alliance/settings', { userId, language: createLang }); } catch { /* не критично */ }
      }
      if (data.user) onUserUpdate?.(data.user);
      onJoined(data.guild);
    } catch (e) {
      setError(normalizeAppError(e));
    } finally {
      setBusy(false);
    }
  }

  /** Список поиска: строка запроса + три фильтра пакета. */
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (list || []).filter((g) => {
      if (q && !(`${g.name} ${g.tag}`.toLowerCase().includes(q))) return false;
      if (lang !== 'any' && (g.language || 'en') !== lang) return false;
      if (slots === 'free' && g.memberCount >= g.maxMembers) return false;
      if (joinType !== 'any' && (g.joinMode || 'open') !== joinType) return false;
      return true;
    });
  }, [list, query, lang, slots, joinType]);

  /**
   * «Подобрать альянс» — выбирает лучший вариант по серверным данным, а не
   * первый попавшийся: свободные места, доступный уровень, живая активность.
   */
  function quickPick() {
    const fit = (list || [])
      .filter((g) => g.memberCount < g.maxMembers && (g.minLordLevel || 1) <= lordLevel && g.joinMode !== 'application')
      .sort((a, b) => (b.activityStars || 0) - (a.activityStars || 0) || (b.glory || 0) - (a.glory || 0));
    if (!fit.length) { setError(t('alliance.browser.quickJoinNone')); return; }
    setDetails(fit[0]);
  }

  const createCost = config?.createCostCrystals ?? 500;
  const freeLevel = config?.createFreeLordLevel ?? 15;
  const canFreeCreate = lordLevel >= freeLevel;

  const rowStyle = (i, pitch, top) => ({ position: 'absolute', left: 0, right: 0, top: `${(i * pitch) / 1}%`, height: `${pitch}%` });

  return (
    <div className="tab-content alliance-tab alliance-v3">
      <div
        className={`al-stage al-stage--browser${editor.editing ? ' is-editing' : ''}${blank ? ' is-blank' : ''}`}
        data-screen={screen}
        ref={editor.stageRef}
        style={{ '--al-stage-bg': `url(${blank ? allianceCustomBg(screen) : allianceBgV3(screen)})` }}
        {...editor.handlers}
      >
        {editor.css && <style>{editor.css}</style>}
        <div className="al-stage__editor">
          <button
            type="button"
            className={`al-stage__editor-btn${editor.editing ? ' is-on' : ''}`}
            onClick={() => editor.setEditing(!editor.editing)}
            title={t('alliance.editor.toggle')}
          >✎</button>
          <button
            type="button"
            className={`al-stage__editor-btn${blank ? ' is-on' : ''}`}
            onClick={() => {
              const next = !blank;
              setBlank(next);
              try { localStorage.setItem(BLANK_KEY, next ? '1' : '0'); } catch { /* приватный режим */ }
            }}
            title={t('alliance.editor.blank')}
          >□</button>
          {editor.editing && (
            <>
              <button
                type="button"
                className="al-stage__editor-btn"
                onClick={async () => { setCopied(await editor.copy() ? t('alliance.editor.copied') : ''); setTimeout(() => setCopied(''), 2000); }}
                title={t('alliance.editor.copy')}
              >⧉ {editor.count}</button>
              <button type="button" className="al-stage__editor-btn" onClick={editor.reset} title={t('alliance.editor.reset')}>⟲</button>
              {copied && <span className="al-stage__editor-msg">{copied}</span>}
            </>
          )}
        </div>
        {/* Общего бара возврата на этой вкладке нет — кнопка живёт в сцене. */}
        <button
          type="button"
          className="al-stage__box al-stage__hit al-stage__home al-br__home"
          data-edit-key={`${screen}.home`}
          style={at('home', { left: 3, top: 3, width: 20, height: 4 })}
          onClick={onHome}
        >
          <span aria-hidden>‹</span> {t('alliance.topBar.home')}
        </button>
        {/* У «Создать» полоса вкладок выше (15%), поэтому заголовок поднимаем:
            иначе он ложился прямо на вкладки. */}
        <div className="al-stage__box al-br__title" data-edit-key={`${screen}.title`} style={at('title', L.title)}>
          {t('alliance.title')}
        </div>
        {/* Подзаголовок только на «Найти»: на фоне v4 под него есть место
            лишь там, на остальных экранах он ложился на рамки. */}
        {screen === 'find' && (
          <div className="al-stage__box al-br__subtitle" data-edit-key={`${screen}.subtitle`} style={at('subtitle', { left: 12, top: 19.9, width: 76, height: 3 })}>
            {t('alliance.subtitle')}
          </div>
        )}

        {TABS.map((id, i) => (
          <button
            key={id}
            type="button"
            className={`al-stage__box al-stage__hit al-stage__tab${screen === id ? ' is-active' : ''}`}
            data-edit-key={`${screen}.tab${i}`}
            style={at(`tab${i}`, { left: L.tabs.cols[i][0], top: L.tabs.top, width: L.tabs.cols[i][1], height: L.tabs.height })}
            onClick={() => { setScreen(id); setError(''); setInfo(''); }}
            aria-current={screen === id ? 'page' : undefined}
          >
            {t(`alliance.browser.tab.${id}`)}
          </button>
        ))}

        {error && <p className="al-br__msg al-br__msg--error">{error}</p>}
        {info && <p className="al-br__msg">{info}</p>}

        {/* ── Найти альянс ── */}
        {screen === 'find' && (
          <>
            <img className="al-stage__box al-br__search-icon" src={allianceIcon('search')} alt="" aria-hidden
              data-edit-key={`${screen}.searchIcon`}
              style={at('searchIcon', { left: L.search.left + 1.4, top: L.search.top + 1.4, width: 4, height: 2.4 })} />
            <input
              className="al-stage__box al-br__search"
              data-edit-key={`${screen}.search`}
              style={at('search', L.search)}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('alliance.browser.searchPh')}
              aria-label={t('alliance.browser.searchPh')}
            />
            <button
              type="button"
              className={`al-stage__box al-stage__hit al-br__filter-btn${showFilters ? ' is-on' : ''}`}
              data-edit-key={`${screen}.filterBtn`}
              style={at('filterBtn', L.filterBtn)}
              onClick={() => setShowFilters((v) => !v)}
              aria-label={t('alliance.browser.filters')}
            >
              <img src={allianceIcon('filter')} alt="" aria-hidden />
            </button>

            {[
              { key: 'lang', value: lang, set: setLang, options: LANGS, icon: 'language' },
              { key: 'slots', value: slots, set: setSlots, options: SLOTS, icon: 'members' },
              { key: 'join', value: joinType, set: setJoinType, options: JOIN_FILTER, icon: 'open-join' },
            ].map((f, i) => (
              <button
                key={f.key}
                type="button"
                className={`al-stage__box al-stage__hit al-br__chip${f.value !== 'any' ? ' is-on' : ''}`}
                data-edit-key={`${screen}.chip${i}`}
                style={at(`chip${i}`, { left: L.chips.cols[i][0], top: L.chips.top, width: L.chips.cols[i][1], height: L.chips.height })}
                onClick={() => {
                  const next = f.options[(f.options.indexOf(f.value) + 1) % f.options.length];
                  f.set(next);
                }}
              >
                <img src={allianceIcon(f.icon)} alt="" aria-hidden />
                {t(`alliance.browser.filter_${f.key}_${f.value}`)}
              </button>
            ))}

            <div className="al-stage__box al-stage__scroll al-br__list" data-edit-key={`${screen}.list`} style={at('list', L.list)}>
              {loading && <p className="al-br__empty">{t('common.loading')}</p>}
              {!loading && visible.length === 0 && <p className="al-br__empty">{t('alliance.browser.emptySearch')}</p>}
              {visible.map((g, i) => (
                <div key={g.id} style={rowStyle(i, 33.3)} className="al-br__row">
                  <AllianceCard guild={g} lordLevel={lordLevel} onOpen={setDetails} t={t} />
                </div>
              ))}
            </div>

            <button
              type="button"
              className="al-stage__box al-stage__hit al-stage__cta al-br__quick"
              data-edit-key={`${screen}.quick`}
              style={at('quick', L.quick)}
              onClick={quickPick}
            >
              {t('alliance.browser.quickJoin')}
            </button>
          </>
        )}

        {/* ── Мои заявки ── */}
        {screen === 'applications' && (
          <>
            <div className="al-stage__box al-br__strip" data-edit-key={`${screen}.strip`} style={at('strip', L.strip)}>
              <img src={allianceIcon('join-application')} alt="" aria-hidden />
              {t('alliance.browser.appsHint')}
            </div>

            <div className="al-stage__box al-stage__scroll al-br__list" data-edit-key={`${screen}.list`} style={at('list', L.list)}>
              {apps === null && <p className="al-br__empty">{t('common.loading')}</p>}
              {apps?.length === 0 && <p className="al-br__empty">{t('alliance.browser.appsEmpty')}</p>}
              {(apps || []).map((a, i) => (
                <div key={a.guildId} style={rowStyle(i, 31.4)} className="al-br__row">
                  <div className={`al-br__app is-${a.status}`}>
                    <span className="al-br__card-emblem"><AllianceEmblem emblem={a.emblem} size={48} /></span>
                    <span className="al-br__card-body">
                      <b className="al-br__card-name">[{a.tag || '—'}] {a.name}</b>
                      <span className="al-br__card-line">
                        {new Date(a.resolvedAt || a.at).toLocaleDateString()}
                        {a.status === 'pending' && a.expiresAt
                          ? ` · ${t('alliance.browser.appExpires', { n: Math.max(0, Math.ceil((a.expiresAt - Date.now()) / 86400000)) })}`
                          : ''}
                      </span>
                    </span>
                    <span className="al-br__app-side">
                      <em className={`al-br__status al-br__status--${a.status}`}>{t(`alliance.browser.appStatus_${a.status}`)}</em>
                      {a.status === 'pending' && (
                        <button type="button" className="al-br__app-cancel" disabled={busy} onClick={() => cancelApplication(a.guildId)}>
                          {t('alliance.browser.appCancel')}
                        </button>
                      )}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="al-stage__box al-stage__hit al-stage__cta al-br__footer"
              data-edit-key={`${screen}.footer`}
              style={at('footer', L.footer)}
              onClick={() => setScreen('find')}
            >
              {t('alliance.browser.goSearch')}
            </button>
          </>
        )}

        {/* ── Создать ── */}
        {screen === 'create' && (
          <>
            <div className="al-stage__box al-br__preview" data-edit-key={`${screen}.preview`} style={at('preview', L.preview)}>
              <img src={allianceEmblemArt(art)} alt="" aria-hidden style={{ filter: EMBLEM_TINTS[tint] }} />
            </div>

            {/* Две широкие полосы под гербом — название и тег. */}
            <label className="al-stage__box al-br__input" data-edit-key={`${screen}.name`} style={at('name', L.name)}>
              <span>{t('alliance.browser.namePh')}</span>
              <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
            </label>
            {name && nameError && <p className="al-br__msg al-br__msg--error">{nameError}</p>}
            <label className="al-stage__box al-br__input" data-edit-key={`${screen}.tag`} style={at('tag', L.tag)}>
              <span>{t('alliance.browser.tagPh')}</span>
              <input value={tag} maxLength={4} onChange={(e) => setTag(e.target.value.toUpperCase())} />
            </label>

            {/* Гербы пакета: гнёзд на фоне пять, гербов восемь — полоса с
                прокруткой, шаг равен нарисованному гнезду. */}
            <div className="al-stage__box al-br__arts" data-edit-key={`${screen}.arts`} style={at('arts', L.arts)}>
              {ALLIANCE_EMBLEMS.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`al-br__art${art === id ? ' is-on' : ''}`}
                  onClick={() => setArt(id)}
                  aria-label={id}
                  aria-pressed={art === id}
                >
                  <img src={allianceEmblemArt(id)} alt="" aria-hidden style={{ filter: EMBLEM_TINTS[tint] }} />
                </button>
              ))}
            </div>

            {/* Три круга — цветовые акценты. */}
            {Object.keys(EMBLEM_TINTS).map((id, i) => (
              <button
                key={id}
                type="button"
                className={`al-stage__box al-stage__hit al-br__tint al-br__tint--${id}${tint === id ? ' is-on' : ''}`}
                data-edit-key={`${screen}.tint${i}`}
                style={at(`tint${i}`, { left: L.tints.cols[i][0], top: L.tints.top, width: L.tints.cols[i][1], height: L.tints.height })}
                onClick={() => setTint(id)}
                aria-label={t(`alliance.browser.tint_${id}`)}
                aria-pressed={tint === id}
              />
            ))}

            <label className="al-stage__box al-br__input" data-edit-key={`${screen}.language`} style={at('language', L.language)}>
              <span>{t('alliance.browser.language')}</span>
              <select value={createLang} onChange={(e) => setCreateLang(e.target.value)}>
                {['en', 'ru', 'zh'].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
              </select>
            </label>

            <div className="al-stage__box al-br__joinmode" data-edit-key={`${screen}.joinMode`} style={at('joinMode', L.joinMode)}>
              {['open', 'application'].map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`al-br__mode${joinMode === m ? ' is-on' : ''}`}
                  onClick={() => setJoinMode(m)}
                >
                  <img src={allianceIcon(m === 'open' ? 'open-join' : 'join-application')} alt="" aria-hidden />
                  {t(m === 'open' ? 'alliance.browser.joinOpen' : 'alliance.browser.joinApp')}
                </button>
              ))}
            </div>

            {/* Стоимость — в самой кнопке: отдельной рамки под неё на фоне нет. */}
            <button
              type="button"
              className="al-stage__box al-stage__hit al-stage__cta al-br__submit"
              data-edit-key={`${screen}.submit`}
              style={at('submit', L.submit)}
              disabled={busy || Boolean(nameError) || Boolean(tagError)}
              onClick={handleCreate}
            >
              {/* Отдельной иконки «создать альянс» в пакете v4 нет — берём
                  правку герба: кнопка как раз создаёт альянс с выбранным гербом. */}
              <img src={allianceIcon('edit-alliance')} alt="" aria-hidden />
              {t('alliance.browser.createBtn')}
              <em className="al-br__submit-cost">
                {canFreeCreate
                  ? t('alliance.browser.freeCreate', { n: freeLevel })
                  : <>{createCost}<ResourceIcon type="crystals" size="xs" /></>}
              </em>
            </button>
          </>
        )}
      </div>

      {details && (
        <AllianceDetails
          guild={details}
          lordLevel={lordLevel}
          busy={busy}
          onJoin={handleJoin}
          onClose={() => setDetails(null)}
          t={t}
        />
      )}
    </div>
  );
}
