import React, { useEffect, useMemo, useRef, useState } from 'react';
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
    if (replay) return '/arena/index.html?embedded=1&replay=1';
    const A = (battleResult?.teamAResult || []).map((u) => toBa(u.templateId)).filter(Boolean);
    const B = (battleResult?.teamBResult || []).map((u) => toBa(u.templateId)).filter(Boolean);
    const q = new URLSearchParams({ embedded: '1', teamL: A.join(','), teamR: B.join(',') });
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
      try { win.postMessage(replay, '*'); } catch (_) {}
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

  return (
    <div className="battle-scene battle-scene--arena-engine" style={{ position: 'relative', width: '100%' }}>
      <iframe
        ref={iframeRef}
        title="Battle"
        src={src}
        onLoad={sendReplay}
        style={{ width: '100%', aspectRatio: '800 / 1173', border: 0, display: 'block', background: '#0c0e14' }}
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
  );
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
