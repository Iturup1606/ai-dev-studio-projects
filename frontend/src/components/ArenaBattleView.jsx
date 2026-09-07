import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import arenaIdMap from '../data/arenaIdMap.json';
import { HEROES_CATALOG } from '../data/heroesCatalog';
import BattleOutcomePanel from './BattleOutcomePanel';
import { outcomeModeLabel } from '../utils/battleOutcome';
import { useI18n } from '../i18n';
import './BattleScene.css';

/**
 * ArenaBattleView — единый боевой рендер на движке battle-arena (точь-в-точь).
 * Работает во всех режимах (арена / подземелья / карты / PvP / башня), т.к.
 * враги теперь тоже герои. Команды берём из серверного battleResult, переводим
 * heroId AoB → id battle-arena и отдаём движку. По окончании боя показываем
 * РОДНУЮ панель исхода AoB (BattleOutcomePanel + кнопки), а победитель/награды —
 * из серверного battleResult (движок здесь только визуал).
 */
const toBa = (templateId) => arenaIdMap[templateId] || String(templateId || '').replace(/^ba_/, '');

// Скорость боя (×1/×2/×3) помним между боями: в подземельях этажи идут подряд,
// и сбрасывать её на каждом было бы раздражающе. Движок арены принимает 1..3.
const SPEED_KEY = 'aob.battleSpeed';
const SPEEDS = [1, 2, 3];
const readSpeed = () => {
  try {
    const v = Number(localStorage.getItem(SPEED_KEY));
    return SPEEDS.includes(v) ? v : 1;
  } catch (_) { return 1; }
};

export default function ArenaBattleView({
  battleResult,
  outcomeContext,
  onDone,
  onBackToArena,
  onRepeat,
  onNext,
  onUpgradeTeam,
  nextLabel,
  backLabel,
  extraResultInfo,
  fmt = (n) => String(Math.round(Number(n) || 0)),
}) {
  const { t } = useI18n();
  const iframeRef = useRef(null);
  const [done, setDone] = useState(false);

  // Управление боем — кнопки React ПОД боем (не поверх сцены): ускорение и
  // пропуск. Своя панель движка (×N/↻/🔊) в embedded-режиме скрыта (arena/index.html).
  const [speed, setSpeed] = useState(readSpeed);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const [skipping, setSkipping] = useState(false);
  useEffect(() => { setSkipping(false); }, [battleResult]);
  const postToArena = (msg) => {
    const win = iframeRef.current && iframeRef.current.contentWindow;
    if (!win) return;
    try { win.postMessage(msg, '*'); } catch (_) {}
  };
  const cycleSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    try { localStorage.setItem(SPEED_KEY, String(next)); } catch (_) {}
    postToArena({ type: 'ba:setSpeed', speed: next });
  };
  const skipBattle = () => {
    if (skipping || done) return;
    setSkipping(true);
    postToArena({ type: 'ba:skip' });   // движок докрутит реплей и пришлёт ba:battleEnded
  };

  // ТЕЛЕФОН (любая ориентация): бой на ВЕСЬ экран — портал в body, fixed 100dvh.
  // Движок сам выбирает поле по форме экрана: книжный — вертикальная карта и
  // тройка в три ряда, альбомный — прежняя сцена 16:9 (layoutStage в engine.js).
  // ДЕСКТОП — бой рамкой по центру колонки, на весь экран не разворачиваем.
  const MQ = '(max-width: 900px), (orientation: landscape) and (max-height: 640px)';
  const [fullscreen, setFullscreen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia && window.matchMedia(MQ).matches,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia(MQ);
    const on = () => setFullscreen(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Серверный лог боя (по-действийный). Если он есть — арена ВОСПРОИЗВОДИТ его
  // (детерминизм: HP/цели/статусы из лога), иначе — сама симулирует по составам.
  const replay = useMemo(() => {
    const A = battleResult?.teamAResult || [];
    const B = battleResult?.teamBResult || [];
    const log = battleResult?.log;
    if (!Array.isArray(log) || !log.length) return null;
    return {
      type: 'ba:replay',
      teamL: A.map((u) => toBa(u.templateId)).filter(Boolean),
      teamR: B.map((u) => toBa(u.templateId)).filter(Boolean),
      idsL: A.map((u) => u.combatantId),
      idsR: B.map((u) => u.combatantId),
      log,
      winner: battleResult?.winner,
    };
  }, [battleResult]);

  const src = useMemo(() => {
    // v= — cache-buster движка арены. До фикса vercel.json rewrite отдавал по
    // /arena/index.html саму SPA (город) — и браузеры успели закешировать её под
    // этим URL. Бамп версии меняет URL и заставляет взять свежий движок, а не
    // протухший SPA из HTTP-кеша. Бампить при замене arena/index.html или движка.
    if (replay) return '/arena/index.html?embedded=1&replay=1&v=2';
    const A = (battleResult?.teamAResult || []).map((u) => toBa(u.templateId)).filter(Boolean);
    const B = (battleResult?.teamBResult || []).map((u) => toBa(u.templateId)).filter(Boolean);
    const q = new URLSearchParams({ embedded: '1', teamL: A.join(','), teamR: B.join(','), speed: String(speedRef.current), v: '2' });
    return `/arena/index.html?${q.toString()}`;
  }, [battleResult, replay]);

  // Отправляем реплей в iframe после его загрузки (пара ретраев — на случай,
  // если слушатель движка ещё не навешен на момент onLoad).
  const sendReplay = () => {
    if (!replay) return;
    const win = iframeRef.current && iframeRef.current.contentWindow;
    if (!win) return;
    let tries = 0;
    const push = () => {
      try { win.postMessage({ ...replay, speed: speedRef.current }, '*'); } catch (_) {}
      if (++tries < 4) setTimeout(push, 250);
    };
    push();
  };

  useEffect(() => {
    const onMsg = (ev) => {
      const d = ev && ev.data;
      if (d && d.type === 'ba:battleEnded') {
        // пауза, чтобы досмотреть добивание, затем — панель исхода
        setTimeout(() => setDone(true), 1200);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const winner = battleResult?.winner; // A | B | draw — серверный итог

  const view = (
    <div className={`battle-scene battle-scene--arena-engine${fullscreen ? ' battle-scene--fullscreen' : ''}`}>
      <div className="arena-battle-frame">
        <iframe
          ref={iframeRef}
          title="Battle"
          src={src}
          onLoad={sendReplay}
          className="arena-battle-iframe"
          allow="autoplay"
        />

      {done && (
        <div className="battle-result-overlay" style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', pointerEvents: 'none' }}>
          <div className={`battle-banner-wrap battle-banner-wrap--${winner === 'A' ? 'win' : winner === 'draw' ? 'draw' : 'lose'}`} style={{ pointerEvents: 'auto' }}>
            <div className="battle-ribbon">
              <h3 className={`battle-banner ${winner === 'A' ? 'win-text' : 'lose-text'}`}>
                {outcomeContext?.mode === 'worldBoss' && winner !== 'A'
                  ? t('battleScene.bossAttackDone')
                  : winner === 'A' ? t('battleScene.win')
                    : winner === 'draw' ? t('battleScene.draw') : t('battleScene.lose')}
              </h3>
              {outcomeContext && (
                <p className="battle-ribbon__mode">
                  {outcomeModeLabel(outcomeContext.mode, outcomeContext.floor, outcomeContext.isBoss, outcomeContext, t)}
                </p>
              )}
            </div>
            {outcomeContext ? (
              <BattleOutcomePanel battleResult={battleResult} context={outcomeContext} fmt={fmt} />
            ) : extraResultInfo}
          </div>
          <div className="battle-result-actions" style={{ pointerEvents: 'auto' }}>
            <button type="button" className="btn btn-ghost battle-result-actions__back" onClick={onBackToArena || onDone}>
              {backLabel ? '🗺️' : '🏟'} {backLabel || t('battleScene.backArena')}
            </button>
            {winner === 'A' && onRepeat && (
              <button type="button" className="btn btn-ghost battle-result-actions__repeat" onClick={onRepeat}>
                ↻ {t('battleScene.repeat')}
              </button>
            )}
            {winner === 'A' && onNext && (
              <button type="button" className="btn btn-gold battle-result-actions__next" onClick={onNext}>
                {nextLabel || (outcomeContext?.floor ? t('battleScene.nextFloor', { n: outcomeContext.floor + 1 }) : t('battleScene.next'))}
              </button>
            )}
            {winner !== 'A' && onUpgradeTeam && (
              <button type="button" className="btn battle-result-actions__upgrade" onClick={onUpgradeTeam}>
                ⚔ {t('battleScene.upgradeTeam')}
              </button>
            )}
          </div>
        </div>
      )}
      </div>

      {!done && (
        <div className="arena-battle-controls">
          <button
            type="button"
            className={`arena-ctl arena-ctl--speed${speed > 1 ? ' is-fast' : ''}`}
            onClick={cycleSpeed}
            title={t('battleScene.speed', { n: speed })}
            aria-label={t('battleScene.speed', { n: speed })}
          >
            <span className="arena-ctl__icon" aria-hidden="true">⏩</span>
            <span className="arena-ctl__label">×{speed}</span>
          </button>
          <button
            type="button"
            className="arena-ctl arena-ctl--skip"
            onClick={skipBattle}
            disabled={skipping}
            title={t('battleScene.skipAnim')}
            aria-label={t('battleScene.skipAnim')}
          >
            <span className="arena-ctl__icon" aria-hidden="true">⏭</span>
            <span className="arena-ctl__label">{t('battleScene.skip')}</span>
          </button>
        </div>
      )}
    </div>
  );

  return fullscreen ? createPortal(view, document.body) : view;
}

const HERO_TEMPLATE_IDS = new Set(HEROES_CATALOG.map((h) => h.templateId));

// Мировые боссы: не герои каталога, но у них есть боевые спрайты в движке
// battle-arena (arena/heroes.js, bench+boss). templateId босса = его id в
// arena/heroes.js, поэтому toBa() отдаёт его как есть (fallback), и движок
// умеет его нарисовать (крупный масштаб + супер-тема). Держим отдельный список,
// чтобы бой мирового босса тоже шёл через движок арены, а не статичный BattleScene.
const ARENA_BOSS_IDS = new Set([
  'gravemaw_colossus_prime',
  'morvella_blood_eclipse',
  'tharos_abyssal_leviathan',
]);

/**
 * Все бойцы рисуемы движком arena (герои каталога ИЛИ мировые боссы со спрайтами)?
 * Только тогда рендерим движком. Иначе (монстры PvE без пары) — фолбэк на BattleScene.
 */
export function canRenderInArena(battleResult) {
  const all = [...(battleResult?.teamAResult || []), ...(battleResult?.teamBResult || [])];
  if (!all.length) return false;
  return all.every((u) => u && u.templateId
    && (HERO_TEMPLATE_IDS.has(u.templateId) || ARENA_BOSS_IDS.has(u.templateId)));
}
