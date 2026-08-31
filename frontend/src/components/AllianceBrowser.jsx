import React, { useState, useEffect, useCallback, useMemo } from 'react';
import ResourceIcon from './ResourceIcon';
import { AllianceEmblem } from './AllianceEmblem';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { allianceBgV3, allianceCustomBg, allianceIcon, allianceEmblemArt, ALLIANCE_EMBLEMS, EMBLEM_TINTS, emblemTint } from '../utils/allianceAssetsV3';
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
function AllianceDetails({ guild: g, lordLevel, busy, error = '', onJoin, onClose, t }) {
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
        {/* Ошибка вступления — ВНУТРИ листа: раньше она рендерилась в сцене
            под оверлеем, и отказ («альянс заполнился») выглядел как сломанная
            кнопка. */}
        {error && <p className="al-br__details-error sheet-error">{error}</p>}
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

export default function AllianceBrowser({ userId, lordLevel, resources, onJoined, onUserUpdate, onHome }) {
  const { t, locale } = useI18n();
  const [screen, setScreen] = useState('find');
  const [list, setList] = useState(null);
  const [apps, setApps] = useState(null);
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [details, setDetails] = useState(null);
  // «Пустой фон» больше не переключается с экрана — фон всегда настоящий.
  const blank = false;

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
  const [tint, setTint] = useState('steel');
  const [createLang, setCreateLang] = useState(() => (['en', 'ru', 'zh'].includes(locale) ? locale : 'en'));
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
  const crystalsHave = Math.floor(resources?.crystals || 0);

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
        {/* Возврат — в нарисованном уголке со стрелкой. */}
        <button
          type="button"
          className="al-stage__box al-stage__hit al-stage__home al-stage__home--icon al-br__home"
          data-edit-key={`${screen}.home`}
          style={at('home', L.home)}
          onClick={onHome}
          aria-label={t('alliance.topBar.home')}
        >
          <span aria-hidden>‹</span>
        </button>
        <div className="al-stage__box al-br__title" data-edit-key={`${screen}.title`} style={at('title', L.title)}>
          {t('alliance.title')}
        </div>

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
            <div className="al-stage__box al-stage__scroll al-br__content" data-edit-key={`${screen}.content`} style={at('content', L.content)}>
              <div className="al-br__searchrow">
                <label className="al-br__search al-frame">
                  <img src={allianceIcon('search')} alt="" aria-hidden />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('alliance.browser.searchPh')}
                    aria-label={t('alliance.browser.searchPh')}
                  />
                </label>
                <button
                  type="button"
                  className={`al-br__filter-btn al-frame${showFilters ? ' al-frame--active' : ''}`}
                  onClick={() => setShowFilters((v) => !v)}
                  aria-label={t('alliance.browser.filters')}
                >
                  <img src={allianceIcon('filter')} alt="" aria-hidden />
                </button>
              </div>

              <div className="al-br__chips">
                {[
                  { key: 'lang', value: lang, set: setLang, options: LANGS, icon: 'language' },
                  { key: 'slots', value: slots, set: setSlots, options: SLOTS, icon: 'members-count' },
                  { key: 'join', value: joinType, set: setJoinType, options: JOIN_FILTER, icon: 'open-join' },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className={`al-br__chip al-frame${f.value !== 'any' ? ' al-frame--active' : ''}`}
                    onClick={() => f.set(f.options[(f.options.indexOf(f.value) + 1) % f.options.length])}
                  >
                    <img src={allianceIcon(f.icon)} alt="" aria-hidden />
                    {t(`alliance.browser.filter_${f.key}_${f.value}`)}
                  </button>
                ))}
              </div>

              <div className="al-br__list">
                {loading && <p className="al-br__empty">{t('common.loading')}</p>}
                {!loading && visible.length === 0 && <p className="al-br__empty">{t('alliance.browser.emptySearch')}</p>}
                {visible.map((g) => (
                  <AllianceCard key={g.id} guild={g} lordLevel={lordLevel} onOpen={setDetails} t={t} />
                ))}
              </div>
            </div>

            <button
              type="button"
              className="al-stage__box al-stage__hit al-frame al-btn al-btn--primary al-br__quick"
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
            <div className="al-stage__box al-stage__scroll al-br__content" data-edit-key={`${screen}.content`} style={at('content', L.content)}>
              <p className="al-heading">{t('alliance.browser.appsHint')}</p>
              <div className="al-br__list">
                {apps === null && <p className="al-br__empty">{t('common.loading')}</p>}
                {apps?.length === 0 && <p className="al-br__empty">{t('alliance.browser.appsEmpty')}</p>}
                {(apps || []).map((a) => (
                  <div key={a.guildId} className={`al-br__app al-frame is-${a.status}`}>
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
                ))}
              </div>
            </div>

            <button
              type="button"
              className="al-stage__box al-stage__hit al-frame al-btn al-br__footer"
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
            {/* Предпросмотр — в нарисованный щит на постаменте. */}
            <div className="al-stage__box al-br__preview" data-edit-key={`${screen}.preview`} style={at('preview', L.preview)}>
              <img src={allianceEmblemArt(art)} alt="" aria-hidden style={{ filter: emblemTint(tint) }} />
            </div>

            <div className="al-stage__box al-stage__scroll al-br__content" data-edit-key={`${screen}.content`} style={at('content', L.content)}>
              <label className="al-br__input al-frame">
                <span>{t('alliance.browser.namePh')}</span>
                <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
              </label>
              {name && nameError && <p className="al-br__msg al-br__msg--error">{nameError}</p>}
              <label className="al-br__input al-frame">
                <span>{t('alliance.browser.tagPh')}</span>
                <input value={tag} maxLength={4} onChange={(e) => setTag(e.target.value.toUpperCase())} />
              </label>

              {/* Гербов восемь — своя сетка 4×2, нарисованных гнёзд под них нет. */}
              <div className="al-br__arts">
                {ALLIANCE_EMBLEMS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={`al-br__art${art === id ? ' is-on' : ''}`}
                    onClick={() => setArt(id)}
                    aria-label={id}
                    aria-pressed={art === id}
                  >
                    <img src={allianceEmblemArt(id)} alt="" aria-hidden style={{ filter: emblemTint(tint) }} />
                  </button>
                ))}
              </div>

              <div className="al-br__tints">
                {Object.keys(EMBLEM_TINTS).map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={`al-br__tint al-br__tint--${id}${tint === id ? ' is-on' : ''}`}
                    onClick={() => setTint(id)}
                    aria-label={t(`alliance.browser.tint_${id}`)}
                    aria-pressed={tint === id}
                  />
                ))}
              </div>

              <label className="al-br__input al-frame">
                <span>{t('alliance.browser.language')}</span>
                <select value={createLang} onChange={(e) => setCreateLang(e.target.value)}>
                  {['en', 'ru', 'zh'].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
                </select>
              </label>

              <div className="al-br__joinmode">
                {['open', 'application'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`al-br__mode al-frame${joinMode === m ? ' al-frame--active' : ''}`}
                    onClick={() => setJoinMode(m)}
                  >
                    <img src={allianceIcon(m === 'open' ? 'open-join' : 'join-application')} alt="" aria-hidden />
                    {t(m === 'open' ? 'alliance.browser.joinOpen' : 'alliance.browser.joinApp')}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="al-stage__box al-stage__hit al-frame al-btn al-btn--primary al-br__submit"
              data-edit-key={`${screen}.submit`}
              style={at('submit', L.submit)}
              disabled={busy || Boolean(nameError) || Boolean(tagError) || (!canFreeCreate && crystalsHave < createCost)}
              onClick={handleCreate}
            >
              {t('alliance.browser.createBtn')}
              <em className="al-br__submit-cost">
                {canFreeCreate
                  ? t('alliance.browser.freeCreate', { n: freeLevel })
                  : <>{createCost}<ResourceIcon type="crystals" size="xs" /></>}
              </em>
              {/* Баланс рядом с ценой: нехватка алмазов раньше узнавалась
                  серверной ошибкой ПОСЛЕ заполнения всей формы. */}
              {!canFreeCreate && (
                <em className={`al-br__submit-balance${crystalsHave < createCost ? ' is-lack' : ''}`}>
                  {t('alliance.browser.youHave', { n: fmt(crystalsHave) })}
                </em>
              )}
            </button>
          </>
        )}
      </div>

      {details && (
        <AllianceDetails
          guild={details}
          lordLevel={lordLevel}
          busy={busy}
          error={error}
          onJoin={handleJoin}
          onClose={() => { setDetails(null); setError(''); }}
          t={t}
        />
      )}
    </div>
  );
}
