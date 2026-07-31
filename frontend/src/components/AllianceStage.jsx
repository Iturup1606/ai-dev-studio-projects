import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { AllianceEmblem } from './AllianceEmblem';
import { allianceBg } from '../utils/allianceAssets';
import { ALLIANCE_LAYOUT, box } from './allianceLayout';
import useStageEditor from './useStageEditor';
import './AllianceStage.css';

/**
 * Каркас экрана альянса (1.9.25): фон пакета работает как СЕТКА, а не подложка.
 *
 * Раньше поверх фона лежала обычная вёрстка — получались двойные рамки и
 * «шапка на шапке»: фон рисовал свою планку ресурсов и свои вкладки, а сверху
 * шли ещё наши. Теперь планка, герб, название и вкладки встают ровно в те
 * рамки, что нарисованы на картинке (координаты — в allianceLayout.js).
 *
 * Содержимое раздела приходит через children и позиционируется теми же долями.
 */

const TREASURY_RES = ['gold', 'wood', 'stone', 'iron'];

export default function AllianceStage({
  tab,
  sections,
  guild,
  resources,
  onHome,
  onTab,
  onOpenSettings,
  canEditSettings = false,
  children,
}) {
  const { t } = useI18n();
  const shell = ALLIANCE_LAYOUT.SHELL[tab] || ALLIANCE_LAYOUT.SHELL.overview;
  // Режим правки: владелец включает «✎», двигает блоки и забирает координаты.
  const editor = useStageEditor();
  const [copied, setCopied] = useState('');
  const at = (key, rect) => editor.styleFor(`${tab}.${key}`, box(rect));

  return (
    <div
      className={`al-stage${editor.editing ? ' is-editing' : ''}`}
      style={{ '--al-stage-bg': `url(${allianceBg(tab)})` }}
      ref={editor.stageRef}
      {...editor.handlers}
    >
      {/* Планка ресурсов — в верхней рамке фона. */}
      <div className="al-stage__box al-stage__topbar" data-edit-key={`${tab}.topbar`} style={at('topbar', shell.topbar)}>
        <button type="button" className="al-stage__hit al-stage__home" onClick={onHome}>
          <span aria-hidden>‹</span> {t('alliance.topBar.home')}
        </button>
        {TREASURY_RES.map((res) => (
          <span key={res} className="al-stage__res">
            <ResourceIcon type={res} size="sm" />
            {fmt(Math.floor(resources?.[res] || 0))}
          </span>
        ))}
      </div>

      {/* Герб — в квадратную/щитовую рамку шапки. */}
      <div className="al-stage__box al-stage__emblem" data-edit-key={`${tab}.emblem`} style={at('emblem', shell.emblem)}>
        <AllianceEmblem emblem={guild?.emblem} size={64} />
      </div>

      {/* Название, уровень и состав — в полосы шапки. У «Участников» полосы
          две (слева и справа от щита), у остальных фонов одна широкая. */}
      <div className="al-stage__box al-stage__ident" data-edit-key={`${tab}.ident`} style={at('ident', shell.ident)}>
        <b className="al-stage__name">[{guild?.tag}] {guild?.name}</b>
        <span className="al-stage__lvl">{t('alliance.lvlShort', { n: guild?.level })}</span>
        {!shell.identRight && (
          <span className="al-stage__members"><span aria-hidden>👥</span> {guild?.memberCount} / {guild?.maxMembers}</span>
        )}
      </div>
      {shell.identRight && (
        <div className="al-stage__box al-stage__ident" data-edit-key={`${tab}.identRight`} style={at('identRight', shell.identRight)}>
          <span className="al-stage__members"><span aria-hidden>👥</span> {guild?.memberCount} / {guild?.maxMembers}</span>
        </div>
      )}

      {/* Пять вкладок — в свои плашки. Подпись, без иконок: так на макете. */}
      {sections.map((id, i) => {
        const col = shell.tabs.cols[i];
        if (!col) return null;
        return (
          <button
            key={id}
            type="button"
            className={`al-stage__box al-stage__hit al-stage__tab${tab === id ? ' is-active' : ''}`}
            data-edit-key={`${tab}.tab${i}`}
            style={at(`tab${i}`, { left: col[0], top: shell.tabs.top, width: col[1], height: shell.tabs.height })}
            onClick={() => onTab(id)}
          >
            {t(`alliance.sections.${id}`)}
          </button>
        );
      })}

      {/* Пятая плашка фона освободилась после чата (он живёт в почте) —
          отдана настройкам альянса. Менять их может только Магистр, поэтому
          остальным кнопка неактивна. */}
      {shell.tabs.cols[4] && (
        <button
          type="button"
          className="al-stage__box al-stage__hit al-stage__tab"
          data-edit-key={`${tab}.tab4`}
          style={at('tab4', { left: shell.tabs.cols[4][0], top: shell.tabs.top, width: shell.tabs.cols[4][1], height: shell.tabs.height })}
          disabled={!canEditSettings}
          onClick={onOpenSettings}
        >
          {t('alliance.sections.settings')}
        </button>
      )}

      {children}

      {/* Меню правки: включается «✎», блоки таскаются пальцем, угол тянется
          за правый нижний край. Значения — в процентах сцены, как в
          allianceLayout.js, чтобы их можно было перенести в код как есть. */}
      <div className="al-stage__editor">
        <button
          type="button"
          className={`al-stage__editor-btn${editor.editing ? ' is-on' : ''}`}
          onClick={() => editor.setEditing(!editor.editing)}
          title={t('alliance.editor.toggle')}
        >✎</button>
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
