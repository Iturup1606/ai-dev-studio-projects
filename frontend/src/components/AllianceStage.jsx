import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { AllianceEmblem } from './AllianceEmblem';
import { allianceBgV3, allianceCustomBg, allianceIcon } from '../utils/allianceAssetsV3';
import { SHELL, box } from './allianceLayoutV3';
import useStageEditor, { StageEditContext } from './useStageEditor';
import './AllianceStage.css';

/**
 * Каркас внутренних экранов альянса (V3, пакет alliance-internal-v2).
 *
 * Фон каждой вкладки — СВОЙ и на весь экран: на нём нарисованы пустые рамки, а
 * числа, подписи и кнопки живут в React поверх. У каждого фона своя высота
 * шапки и своя полоса вкладок, поэтому геометрия берётся из SHELL по экрану, а
 * не одна на всех (координаты сняты с самих картинок).
 *
 * Вкладок ровно пять: ОБЗОР, РАЗВИТИЕ, БИТВЫ, УЧАСТНИКИ, НАСТРОЙКИ. Чат убран —
 * переписка альянса живёт в почте.
 */

const TREASURY_RES = ['gold', 'wood', 'stone', 'iron'];

/** Ключ переключателя «пустой фон» — общий для всех экранов альянса. */
export const BLANK_KEY = 'aob_alliance_blank_bg';

export default function AllianceStage({
  tab,
  screen,
  sections,
  guild,
  onHome,
  onTab,
  children,
}) {
  const { t } = useI18n();
  const bgKey = screen || tab;
  const shell = SHELL[bgKey] || SHELL.overview;
  // Режим правки: владелец включает «✎», двигает блоки и забирает координаты.
  const editor = useStageEditor(bgKey);
  const [copied, setCopied] = useState('');
  // «Пустой фон» (просьба владельца): рисунок пакета убирается, и экран остаётся
  // голой сценой под свои картинки. Флаг локальный — это инструмент разработки.
  const [blank, setBlank] = useState(() => localStorage.getItem(BLANK_KEY) === '1');
  const toggleBlank = () => {
    const next = !blank;
    setBlank(next);
    try { localStorage.setItem(BLANK_KEY, next ? '1' : '0'); } catch { /* приватный режим */ }
  };
  const at = (key, rect) => editor.styleFor(`${bgKey}.${key}`, box(rect));

  return (
    <div
      className={`al-stage${editor.editing ? ' is-editing' : ''}${blank ? ' is-blank' : ''}`}
      data-screen={bgKey}
      style={{ '--al-stage-bg': `url(${blank ? allianceCustomBg(bgKey) : allianceBgV3(bgKey)})` }}
      ref={editor.stageRef}
      {...editor.handlers}
    >
      {/* Правки элементов без ключа живут отдельным правилом CSS. */}
      {editor.css && <style>{editor.css}</style>}
      {/* Верхняя планка: «домой» и КАЗНА альянса (решение владельца: свои
          ресурсы внутри альянса не показываем — там важен общий котёл). */}
      <button
        type="button"
        className={`al-stage__box al-stage__hit al-stage__home${shell.home.width < 10 ? ' al-stage__home--icon' : ''}`}
        data-edit-key={`${bgKey}.home`}
        style={at('home', shell.home)}
        onClick={onHome}
        aria-label={t('alliance.topBar.home')}
      >
        {/* На новых фонах планка занята ячейками казны, и «домой» живёт в
            угловом орнаменте — там помещается только стрелка. */}
        <span aria-hidden>‹</span>
        {shell.home.width >= 10 && <> {t('alliance.topBar.home')}</>}
      </button>
      {TREASURY_RES.map((res, i) => (
        <span
          key={res}
          className="al-stage__box al-stage__res"
          data-edit-key={`${bgKey}.res${i}`}
          style={at(`res${i}`, shell.res[i])}
        >
          {/* На новых фонах значки ресурсов уже нарисованы в ячейках —
              свои не дублируем, иначе в клетке две иконки. */}
          {!shell.resIconsPainted && <ResourceIcon type={res} size="sm" />}
          {fmt(Math.floor(guild?.treasury?.[res] || 0))}
        </span>
      ))}
      {/* Пятая нарисованная ячейка (фон «Настроек») — активность альянса. */}
      {shell.res[4] && (
        <span
          className="al-stage__box al-stage__res"
          data-edit-key={`${bgKey}.res4`}
          style={at('res4', shell.res[4])}
        >
          {fmt(Math.floor(guild?.activityStars || 0))}
        </span>
      )}

      {/* Герб — в нарисованный щит слева от названия. */}
      <div
        className="al-stage__box al-stage__emblem"
        data-edit-key={`${bgKey}.emblem`}
        style={at('emblem', shell.emblem)}
      >
        {/* Герб — картинка пакета: у альянсов без выбранного герба он
            подставляется устойчиво по их же данным (см. AllianceEmblem). */}
        <AllianceEmblem emblem={guild?.emblem} size={64} />
      </div>

      {/* Название, уровень и состав — только на «Обзоре» (решение владельца:
          на остальных вкладках это лишний повтор, место нужно содержимому). */}
      {bgKey === 'overview' && (
        <div
          className="al-stage__box al-stage__ident"
          data-edit-key={`${bgKey}.ident`}
          style={at('ident', shell.ident)}
        >
          <b className="al-stage__name">[{guild?.tag}] {guild?.name}</b>
          <span className="al-stage__lvl">{t('alliance.lvlShort', { n: guild?.level })}</span>
          <span className="al-stage__members">
            <img src={allianceIcon('members-count')} alt="" aria-hidden className="al-stage__ico" />
            {guild?.memberCount} / {guild?.maxMembers}
          </span>
        </div>
      )}

      {/* Пять вкладок в свои плашки. Активная подсвечена самим фоном. */}
      {sections.map((id, i) => {
        const col = shell.tabs.cols[i];
        if (!col) return null;
        return (
          <button
            key={id}
            type="button"
            className={`al-stage__box al-stage__hit al-stage__tab${tab === id ? ' is-active' : ''}`}
            data-edit-key={`${bgKey}.tab${i}`}
            style={at(`tab${i}`, { left: col[0], width: col[1], top: shell.tabs.top, height: shell.tabs.height })}
            onClick={() => onTab(id)}
            aria-current={tab === id ? 'page' : undefined}
          >
            {t(`alliance.sections.${id}`)}
          </button>
        );
      })}

      <StageEditContext.Provider value={{ at, tab: bgKey }}>
        {children}
      </StageEditContext.Provider>

      {/* Меню правки: «✎» включает перетаскивание, «⧉» кладёт координаты в буфер. */}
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
          onClick={toggleBlank}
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
    </div>
  );
}
