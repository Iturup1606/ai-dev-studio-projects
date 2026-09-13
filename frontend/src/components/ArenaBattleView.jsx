import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import WebApp from '@twa-dev/sdk';
import arenaIdMap from '../data/arenaIdMap.json';
import { HEROES_CATALOG } from '../data/heroesCatalog';
import BattleOutcomePanel from './BattleOutcomePanel';
import { arenaCardAssets } from './ArenaHeroCard';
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

/**
 * ПЕРСИСТЕНТНЫЙ iframe движка (телефон/fullscreen).
 *
 * Раньше на каждый бой ArenaBattleView монтировался заново → iframe создавался
 * заново → движок повторно качал и ДЕКОДИЛ листы участников (6 героев ≈ 3.8 МБ,
 * ~56 млн пикселей, ~215 МБ сырого битмапа). Отсюда «бой долго открывается».
 *
 * Теперь iframe живёт вне React-дерева (в body) и переживает размонтирование:
 * кэш картинок движка не сбрасывается, второй и последующие бои стартуют
 * мгновенно. Перемещать iframe по DOM нельзя (reparent = перезагрузка), поэтому
 * он всегда position:fixed на весь экран, а показ/скрытие — через opacity и
 * z-index. Контейнер боя в этом режиме делаем прозрачным (класс ниже), чтобы
 * сцена была видна, а кнопки/панель исхода остались поверх.
 */
const ENGINE_SRC = '/arena/index.html?embedded=1&replay=1&v=3';
let engineHost = null;
let engineFrame = null;
let engineRetry = 0;

// ── Готовность движка (рукопожатие ba:ready) ──────────────────────────────
// Движок шлёт ba:ready один раз на загрузку документа — после регистрации
// слушателя message. До сигнала реплей в iframe уходит вслепую и на медленной
// сети тонул в ещё не поднявшемся документе (чёрный экран боя). Флаг нужен
// гейту авто-старта (BattleTab) и старту доставки; сама доставка надёжна и без
// него — см. цикл переотправок до ack ba:battleStarted.
let engineReady = false;
// Версия формата лога, которую понимает поднятый движок (из ba:ready; старый
// движок без поля — 0). Лог сервера новее — движок открыт до деплоя, пересоздаём.
let engineLogVersion = 0;
const engineReadyWaiters = new Set();
const engineMsgListeners = new Set();
const frameLoadListeners = new Set();

export function isArenaEngineReady() {
  return engineReady && !!engineFrame;
}

/** Подписка на готовность движка: если уже готов — колбэк сразу. Возвращает отписку. */
export function subscribeArenaEngineReady(fn) {
  if (isArenaEngineReady()) { fn(); return () => {}; }
  engineReadyWaiters.add(fn);
  return () => engineReadyWaiters.delete(fn);
}

function onEngineMessage(fn) {
  engineMsgListeners.add(fn);
  return () => engineMsgListeners.delete(fn);
}

// Одно сообщение движка слышат два слушателя (модульный и компонента) —
// обрабатываем его один раз: иначе один ba:ready дважды будил ожидающих.
const dispatchedEngineMessages = new WeakSet();

function dispatchEngineMessage(d) {
  if (!d || typeof d !== 'object') return;
  if (dispatchedEngineMessages.has(d)) return;
  dispatchedEngineMessages.add(d);
  if (d.type === 'ba:ready') {
    engineReady = true;
    engineLogVersion = Number(d.logVersion) || 0;
    // Сначала забираем и чистим список, потом зовём: ожидающий может тут же
    // подписаться снова (пересоздал устаревший движок и ждёт его ba:ready) —
    // чистка после вызова стёрла бы эту подписку.
    const waiters = [...engineReadyWaiters];
    engineReadyWaiters.clear();
    waiters.forEach((fn) => { try { fn(); } catch (_) {} });
  }
  [...engineMsgListeners].forEach((fn) => { try { fn(d); } catch (_) {} });
}

// Единый window-слушатель: ставится с первым созданием iframe (прогрев идёт с
// экрана этажа — сигнал готовности ловим ещё до входа в бой).
let engineWindowListenerOn = false;
function ensureEngineWindowListener() {
  if (engineWindowListenerOn || typeof window === 'undefined') return;
  engineWindowListenerOn = true;
  window.addEventListener('message', (ev) => dispatchEngineMessage(ev && ev.data));
}

function ensureEngineFrame() {
  if (typeof document === 'undefined') return null;
  ensureEngineWindowListener();
  if (engineFrame) return engineFrame;
  engineReady = false;
  engineHost = document.createElement('div');
  engineHost.className = 'arena-engine-host';
  engineHost.setAttribute('aria-hidden', 'true');
  engineHost.style.cssText = 'position:fixed;inset:0;opacity:0;pointer-events:none;z-index:-1;';
  engineFrame = document.createElement('iframe');
  engineFrame.title = 'Battle';
  engineFrame.className = 'arena-battle-iframe';
  engineFrame.setAttribute('allow', 'autoplay');
  engineFrame.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#0c0e14;';
  engineFrame.src = engineRetry ? `${ENGINE_SRC}&retry=${engineRetry}` : ENGINE_SRC;
  // Перезагрузка документа (пересоздание, навигация) — повод дотолкнуть
  // ожидающий реплей; готовность поднимет ba:ready из нового документа.
  engineFrame.onload = () => {
    [...frameLoadListeners].forEach((fn) => { try { fn(); } catch (_) {} });
  };
  engineHost.appendChild(engineFrame);
  document.body.appendChild(engineHost);
  return engineFrame;
}

/** Полное пересоздание движка (watchdog/«Повторить»): битый или протухший документ выбрасываем. */
function recreateEngineFrame() {
  engineReady = false;
  engineRetry += 1;
  if (engineHost && engineHost.parentNode) engineHost.parentNode.removeChild(engineHost);
  engineHost = null;
  engineFrame = null;
  return ensureEngineFrame();
}

/** Сброс модульного состояния движка — только для тестов (vitest), прод не зовёт. */
export function __resetArenaEngineForTests() {
  if (engineHost && engineHost.parentNode) engineHost.parentNode.removeChild(engineHost);
  engineHost = null;
  engineFrame = null;
  engineReady = false;
  engineLogVersion = 0;
  engineRetry = 0;
  engineReadyWaiters.clear();
  engineMsgListeners.clear();
  frameLoadListeners.clear();
}

function postToEngine(msg) {
  const win = engineFrame && engineFrame.contentWindow;
  if (!win) return false;
  try { win.postMessage(msg, '*'); return true; } catch (_) { return false; }
}

function showEngine(on) {
  if (!engineHost) return;
  engineHost.style.opacity = on ? '1' : '0';
  engineHost.style.zIndex = on ? '999' : '-1';
  engineHost.style.pointerEvents = 'none';   // клики всегда у React-оверлея
  // Скрытый движок не рисует и не звучит: раньше он крутил 60 кадров в секунду
  // всю сессию под городом (тот же поток, что и React) — тормоза и батарея.
  postToEngine({ type: on ? 'ba:resume' : 'ba:pause' });
}

/** Статусы, у которых есть подсказка (battleScene.statusTip.* в локалях). */
const STATUS_TIP_KEYS = new Set([
  'burn', 'bleed', 'curse', 'poison', 'wither', 'slow', 'frozen', 'stun', 'silence', 'blind',
  'expose', 'rage', 'buff', 'regen', 'shield', 'fortify', 'taunt', 'vamp', 'immune', 'evasion',
  'haste', 'thorns', 'sleep', 'mark',
]);

/** Сколько ждём первый кадр боя после ack движка, прежде чем показать итог без анимации. */
export const FIRST_FRAME_TIMEOUT_MS = 15000;

// ── Telegram: кнопка «Назад» и вибрация (Bot API 6.1+) ─────────────────────
// Только внутри Telegram (есть initData) — в браузере и в тестах без мока ничего.
function tgWebApp() {
  try {
    return WebApp && WebApp.initData && typeof WebApp.isVersionAtLeast === 'function' && WebApp.isVersionAtLeast('6.1')
      ? WebApp : null;
  } catch (_) { return null; }
}
const HAPTIC_IMPACTS = new Set(['light', 'medium', 'heavy', 'rigid', 'soft']);
function tgImpact(style) {
  const tg = tgWebApp();
  if (!tg || !HAPTIC_IMPACTS.has(style)) return;
  try { tg.HapticFeedback.impactOccurred(style); } catch (_) {}
}
function tgNotify(type) {
  const tg = tgWebApp();
  if (!tg) return;
  try { tg.HapticFeedback.notificationOccurred(type); } catch (_) {}
}
/**
 * Прогрев спрайтов состава ДО входа в бой — зовём с экрана выбора этажа, пока
 * игрок читает список врагов. К моменту «В бой» картинки уже декодированы.
 */
/**
 * Поднять движок ЗАРАНЕЕ, в простое (2.1.x).
 *
 * iframe создавался при первом бое: до первого кадра игрок ждал внешний
 * telegram-web-app.js, index.html, engine.js и heroes.js — почти полмегабайта
 * скриптов, и всё это ПОСЛЕ нажатия «В бой». Теперь документ поднимается,
 * пока игрок ходит по городу, и к бою уже готов принимать реплей.
 *
 * Зовём из простоя (requestIdleCallback), чтобы не мешать первой отрисовке
 * самого приложения.
 */
export function prewarmArenaEngine() {
  if (typeof window === 'undefined' || engineFrame) return;
  const boot = () => { try { ensureEngineFrame(); } catch (_) {} };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(boot, { timeout: 4000 });
  else setTimeout(boot, 1500);
}

export function warmArenaEngine(templateIds) {
  const ids = (templateIds || []).map((id) => toBa(id)).filter(Boolean);
  if (!ids.length) return;
  ensureEngineFrame();
  const send = () => postToEngine({ type: 'ba:warm', teamL: ids, teamR: [] });
  if (!send()) setTimeout(send, 600);   // движок мог ещё не подняться
}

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

/** Рендер через движок battle-arena? Опт-аут: ?arenaEngine=0 или aob_arena_engine='0'. */
export function prefersArenaEngine() {
  try {
    const qp = new URLSearchParams(window.location.search);
    if (qp.get('arenaEngine') === '0' || window.localStorage.getItem('aob_arena_engine') === '0') return false;
  } catch (_) { /* no-op */ }
  return true;
}

/** React-подписка на готовность движка (гейт авто-старта в BattleTab). */
export function useArenaEngineReady() {
  const [ready, setReady] = useState(isArenaEngineReady());
  useEffect(() => subscribeArenaEngineReady(() => setReady(true)), []);
  return ready;
}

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
  // t читаем через ref: payload реплея мемоизирован по battleResult, и смена
  // идентичности t (догрузка словаря локали) не должна порождать новый nonce —
  // иначе цикл доставки перезапустил бы бой посреди показа.
  const tRef = useRef(t);
  tRef.current = t;
  const iframeRef = useRef(null);
  const [done, setDone] = useState(false);
  // Движок не подтвердил старт боя даже после пересоздания iframe → вместо
  // вечного чёрного экрана показываем оверлей с «Повторить»/«Назад».
  const [engineError, setEngineError] = useState(false);
  const [deliveryNonce, setDeliveryNonce] = useState(0);
  /**
   * Первый кадр боя ещё не нарисован (2.1.x).
   *
   * Раньше iframe показывался сразу, а движок в это время качал мегабайты
   * спрайтов — и игрок смотрел ЧЁРНЫЙ ПРЯМОУГОЛЬНИК, не отличая загрузку от
   * поломки. Теперь на это время сверху лежит заставка со счётчиком: вход в
   * бой мгновенный визуально, а сцена проступает, как только движок сообщит
   * ba:battleFirstFrame.
   */
  const [firstFrame, setFirstFrame] = useState(false);
  const firstFrameRef = useRef(false);
  firstFrameRef.current = firstFrame;
  useEffect(() => { setEngineError(false); setFirstFrame(false); setStatusTip(null); }, [battleResult]);

  // Подсказка по бейджу статуса (тап по сцене). Движок касаний не получает —
  // слой приложения лежит поверх; тап уходит ему как ba:tap, ответ ba:statusTip.
  const [statusTip, setStatusTip] = useState(null);
  const tapWRef = useRef(0);   // ширина сцены при последнем тапе — граница подсказки
  useEffect(() => {
    if (!statusTip) return undefined;
    const timer = setTimeout(() => setStatusTip(null), 3500);
    return () => clearTimeout(timer);
  }, [statusTip]);
  const retryEngine = () => {
    setEngineError(false);
    recreateEngineFrame();
    setDeliveryNonce((n) => n + 1); // перезапускает эффект доставки реплея
  };

  // Управление боем — кнопки React ПОД боем (не поверх сцены): ускорение и
  // пропуск. Своя панель движка (×N/↻/🔊) в embedded-режиме скрыта (arena/index.html).
  const [speed, setSpeed] = useState(readSpeed);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const [skipping, setSkipping] = useState(false);
  useEffect(() => { setSkipping(false); }, [battleResult]);
  // Сообщение уходит и во встроенный iframe (десктоп), и в персистентный движок
  // (телефон) — активен всегда ровно один, второй молча игнорирует.
  const postToArena = (msg) => {
    const win = iframeRef.current && iframeRef.current.contentWindow;
    if (win) { try { win.postMessage(msg, '*'); } catch (_) {} }
    postToEngine(msg);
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
    // Бой ещё грузится (первого кадра нет) — докручивать нечего: итог с сервера
    // уже есть, показываем его сразу, а загрузку в движке отменяем.
    if (!firstFrameRef.current) {
      postToArena({ type: 'ba:abort', nonce: replayNonceRef.current });
      setDone(true);
      return;
    }
    postToArena({ type: 'ba:skip' });   // движок докрутит реплей и пришлёт ba:battleEnded
  };

  // Бой ВСЕГДА на весь экран — портал в body, fixed 100dvh. Движок сам выбирает
  // поле по форме экрана: книжный — вертикальная карта и тройка в три ряда,
  // альбомный — сцена 16:9 (layoutStage в engine.js).
  //
  // На десктопе бой раньше был рамкой по центру колонки и выходил крошечным:
  // приложение свёрстано под телефонную ширину, поэтому поднимать max-width у
  // .arena-battle-frame бесполезно — сцену зажимала РОДИТЕЛЬСКАЯ колонка, а не
  // своя ширина. Полный экран обходит колонку целиком и заодно включает на
  // десктопе персистентный движок (быстрый вход в бой), который раньше работал
  // только на телефоне.
  const fullscreen = true;

  // Серверный лог боя (по-действийный). Если он есть — арена ВОСПРОИЗВОДИТ его
  // (детерминизм: HP/цели/статусы из лога), иначе — сама симулирует по составам.
  const replay = useMemo(() => {
    const A = battleResult?.teamAResult || [];
    const B = battleResult?.teamBResult || [];
    const log = battleResult?.log;
    if (!Array.isArray(log) || !log.length) return null;
    const tr = tRef.current;
    // Подписи канваса движка (контра/слабость/причина пропуска/итог) в локали
    // игрока: своего i18n у движка нет. Ключ без перевода — не шлём, движок
    // возьмёт свой английский по умолчанию.
    const ENGINE_TXT = ['counter', 'weak', 'riposte', 'stun', 'frozen', 'delay', 'skip', 'victory', 'defeat', 'draw', 'round', 'super', 'dodge', 'block', 'immune', 'dispel', 'shield'];
    const strings = {};
    for (const k of ENGINE_TXT) {
      const key = `battleScene.engine.${k}`;
      const s = tr(key);
      if (typeof s === 'string' && s && s !== key) strings[k] = s;
    }
    // Переводы имён навыков по skillNameKey (монстры/боссы): тот же приоритет,
    // что у журнала боя (entrySkillName) — перевод, иначе серверное имя.
    const skillNames = {};
    for (const e of log) {
      const key = e && e.skillNameKey;
      if (!key || skillNames[key]) continue;
      const s = tr(key);
      if (typeof s === 'string' && s && s !== key) skillNames[key] = s;
    }
    return {
      type: 'ba:replay',
      // nonce эхом возвращается в ack ba:battleStarted — отличаем подтверждение
      // ЭТОГО боя от ack предыдущего, доигрывающего в том же движке.
      nonce: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      teamL: A.map((u) => toBa(u.templateId)).filter(Boolean),
      teamR: B.map((u) => toBa(u.templateId)).filter(Boolean),
      idsL: A.map((u) => u.combatantId),
      idsR: B.map((u) => u.combatantId),
      // Серверная шкала HP бойца: максимум и старт боя. targetHpLeft в логе —
      // абсолют сервера, и без этой пары движок делил его на свой максимум
      // (статы арены × уровень из localStorage) — полоска врала. Нет полей
      // (старый сервер) — движок остаётся на прежнем поведении.
      hpById: Object.fromEntries([...A, ...B]
        .filter((u) => u.combatantId && Number(u.maxHp) > 0)
        .map((u) => [u.combatantId, {
          maxHp: Number(u.maxHp),
          hp: Number.isFinite(Number(u.startHp)) ? Number(u.startHp) : Number(u.maxHp),
        }])),
      // Цена ульты в ярости (serializeSide → rageCost): движок подсвечивает
      // карточку героя, когда ярость из лога (attackerRage/targetRage) дошла до неё.
      rageById: Object.fromEntries([...A, ...B]
        .filter((u) => u.combatantId && Number(u.rageCost) > 0)
        .map((u) => [u.combatantId, { cost: Number(u.rageCost) }])),
      // Карточки героев в HUD — те же, что в сборнике (ArenaHeroCard): арт
      // card.webp, маска и рамка по редкости. Монстрам карточки нет — портрет.
      cardById: Object.fromEntries([...A, ...B]
        .filter((u) => u.combatantId && u.templateId && !u.monsterId && u.unitType !== 'monster')
        .map((u) => {
          const rarity = HEROES_CATALOG.find((c) => c.templateId === u.templateId)?.rarity;
          return [u.combatantId, { card: `/images/battle-arena/heroes/${u.templateId}/card.webp`, ...arenaCardAssets(rarity) }];
        })),
      log,
      winner: battleResult?.winner,
      logVersion: Number(battleResult?.logVersion) || 0,
      strings,
      skillNames,
    };
  }, [battleResult]);

  const replayNonceRef = useRef(null);
  replayNonceRef.current = replay ? replay.nonce : null;

  // Нет серверного лога — показывать нечего. Раньше движок в этом случае
  // разыгрывал СВОЙ бой по составам (другой исход, чем у сервера) и ещё
  // начислял за него золото/квесты арены в localStorage. Теперь — сразу итог.
  const resultShown = done || !replay;

  // Системная «Назад» Telegram (Android, шапка): раньше посреди боя она
  // закрывала Mini App целиком. В бою — пропуск к итогу, на итоге — выход.
  const backRef = useRef(null);
  backRef.current = resultShown ? (onBackToArena || onDone) : skipBattle;
  useEffect(() => {
    const tg = tgWebApp();
    if (!tg || !tg.BackButton) return undefined;
    const handler = () => { try { if (backRef.current) backRef.current(); } catch (_) {} };
    try { tg.BackButton.onClick(handler); tg.BackButton.show(); } catch (_) { return undefined; }
    return () => { try { tg.BackButton.offClick(handler); tg.BackButton.hide(); } catch (_) {} };
  }, []);
  const winnerRef = useRef(null);
  winnerRef.current = battleResult?.winner;

  const src = useMemo(() => {
    // v= — cache-buster движка арены. До фикса vercel.json rewrite отдавал по
    // /arena/index.html саму SPA (город) — и браузеры успели закешировать её под
    // этим URL. Бамп версии меняет URL и заставляет взять свежий движок, а не
    // протухший SPA из HTTP-кеша. Бампить при замене arena/index.html или движка.
    if (replay) return '/arena/index.html?embedded=1&replay=1&v=3';
    const A = (battleResult?.teamAResult || []).map((u) => toBa(u.templateId)).filter(Boolean);
    const B = (battleResult?.teamBResult || []).map((u) => toBa(u.templateId)).filter(Boolean);
    const q = new URLSearchParams({ embedded: '1', teamL: A.join(','), teamR: B.join(','), speed: String(speedRef.current), v: '3' });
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

  // Телефон + реплей → играем в ПЕРСИСТЕНТНОМ движке (он переживает переход
  // между боями, поэтому кэш спрайтов не сбрасывается). Десктоп и бои без лога
  // остаются на встроенном iframe — там прежнее поведение.
  const useDetached = fullscreen && !!replay;

  // Доставка реплея в персистентный движок по рукопожатию: первый пуш — сразу
  // (если движок уже сигналил ba:ready) или по сигналу готовности, дальше —
  // переотправка раз в 500мс, пока движок не подтвердит приём (ba:battleStarted
  // с нашим nonce). Повторные пуши безопасны: движок дедупит одинаковый реплей.
  // Watchdog щадящий: ack уходит движком сразу после поднятия слушателя, ДО
  // прогрузки спрайтов, поэтому 30с без ack = движок действительно не поднялся
  // (битый документ/протухший кэш) → iframe пересоздаётся; ещё 30с → оверлей
  // ошибки с «Повторить»/«Назад» вместо вечного чёрного экрана.
  useEffect(() => {
    if (!useDetached) return undefined;
    ensureEngineFrame();
    showEngine(true);
    let stopped = false;
    let acked = false;
    let pushTimer = 0;
    let watchdog1 = 0;
    let watchdog2 = 0;
    let firstFrameTimer = 0;
    let gotFirstFrame = false;
    let versionRetried = false;
    // Лог новее движка (движок поднят до деплоя сервера): такой реплей он
    // покажет неверно — не шлём, пересоздаём документ один раз; не помогло
    // (кэш отдал старый движок) — сразу итог без анимации.
    const engineTooOld = () => replay.logVersion > engineLogVersion;
    const push = () => {
      if (stopped || acked) return;
      if (engineTooOld()) return;
      postToEngine({ ...replay, speed: speedRef.current });
      pushTimer = setTimeout(push, 500);
    };
    let offReady = () => {};
    const start = () => {
      if (stopped || acked) return;
      if (engineTooOld()) {
        if (!versionRetried) {
          versionRetried = true;
          recreateEngineFrame();
          offReady = subscribeArenaEngineReady(start);
        } else {
          stopped = true;
          setDone(true);
        }
        return;
      }
      push();
    };
    if (isArenaEngineReady()) start();
    else offReady = subscribeArenaEngineReady(start);
    // Перезагрузка документа iframe — доталкиваем реплей вне очереди 500мс.
    frameLoadListeners.add(push);
    const offMsg = onEngineMessage((d) => {
      if (d && d.type === 'ba:battleFirstFrame' && (!d.nonce || d.nonce === replay.nonce)) {
        gotFirstFrame = true;
        clearTimeout(firstFrameTimer);
        setFirstFrame(true);   // сцена нарисована — снимаем заставку загрузки
      }
      if (d && d.type === 'ba:battleStarted' && (!d.nonce || d.nonce === replay.nonce)) {
        if (!acked && !gotFirstFrame) {
          // ack приходит ДО загрузки листов и снимает оба сторожа. Без своего
          // сторожа первого кадра обрыв сети держал игрока на заставке вечно,
          // хотя итог боя уже пришёл с сервера — показываем его.
          firstFrameTimer = setTimeout(() => {
            if (stopped || gotFirstFrame) return;
            postToEngine({ type: 'ba:abort', nonce: replay.nonce });
            setDone(true);
          }, FIRST_FRAME_TIMEOUT_MS);
        }
        acked = true;
        clearTimeout(pushTimer);
        clearTimeout(watchdog1);
        clearTimeout(watchdog2);
      }
    });
    watchdog1 = setTimeout(() => {
      if (acked || stopped) return;
      recreateEngineFrame(); // документ не отвечает — выбрасываем и собираем заново
    }, 30000);
    watchdog2 = setTimeout(() => {
      if (acked || stopped) return;
      setEngineError(true);
    }, 60000);
    return () => {
      stopped = true;
      clearTimeout(pushTimer);
      clearTimeout(watchdog1);
      clearTimeout(watchdog2);
      clearTimeout(firstFrameTimer);
      frameLoadListeners.delete(push);
      offReady();
      offMsg();
      showEngine(false);
    };
  }, [useDetached, replay, deliveryNonce]);

  useEffect(() => {
    const onMsg = (ev) => {
      const d = ev && ev.data;
      // Роутим сигналы движка в модульное рукопожатие (ba:ready → engineReady,
      // ba:battleStarted → ack цикла доставки).
      dispatchEngineMessage(d);
      if (d && d.type === 'ba:battleFirstFrame') setFirstFrame(true);
      // Удар «в руку»: движок присылает крит/ульту/гибель (он сам в iframe без SDK).
      if (d && d.type === 'ba:haptic' && (!d.nonce || d.nonce === replayNonceRef.current)) tgImpact(d.style);
      if (d && d.type === 'ba:statusTip' && (!d.nonce || d.nonce === replayNonceRef.current)) {
        setStatusTip(STATUS_TIP_KEYS.has(d.status)
          ? { status: d.status, n: Math.max(0, Math.round(Number(d.n) || 0)), x: Number(d.x) || 0, y: Number(d.y) || 0 }
          : null);
      }
      if (d && d.type === 'ba:battleEnded') {
        // Только конец СВОЕГО боя: чужой (прошлый реплей, фоновый бой старого
        // движка без nonce) раньше мог показать итог до начала этого боя.
        const mine = d.nonce ? d.nonce === replayNonceRef.current : firstFrameRef.current;
        if (!mine) return;
        const w = winnerRef.current;
        tgNotify(w === 'A' ? 'success' : w === 'draw' ? 'warning' : 'error');
        // пауза, чтобы досмотреть добивание, затем — панель исхода
        setTimeout(() => setDone(true), 1200);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const winner = battleResult?.winner; // A | B | draw — серверный итог

  const view = (
    <div className={`battle-scene battle-scene--arena-engine${fullscreen ? ' battle-scene--fullscreen' : ''}${useDetached ? ' battle-scene--engine-detached' : ''}`}>
      <div className="arena-battle-frame">
        {/* В detached-режиме сцену рисует персистентный iframe под этим слоем
            (см. ensureEngineFrame): контейнер прозрачный, кнопки и панель исхода
            остаются поверх. Здесьiframe не монтируем — иначе он грузился бы второй раз. */}
        {!useDetached && replay && (
          <iframe
            ref={iframeRef}
            title="Battle"
            src={src}
            onLoad={sendReplay}
            className="arena-battle-iframe"
            allow="autoplay"
          />
        )}

      {useDetached && firstFrame && !engineError && !resultShown && (
        // Прозрачный слой для тапа по бейджам статусов (под кнопками боя).
        <div
          className="arena-tap-layer"
          aria-hidden
          style={{ position: 'absolute', inset: 0, zIndex: 1 }}
          onClick={(e) => {
            if (statusTip) { setStatusTip(null); return; }
            // Координаты — относительно сцены: на ПК она колонкой по центру
            // экрана, а не во весь экран (см. BattleScene.css, hover/pointer).
            const r = e.currentTarget.getBoundingClientRect();
            tapWRef.current = r.width;
            postToEngine({ type: 'ba:tap', x: e.clientX - r.left, y: e.clientY - r.top });
          }}
        />
      )}

      {statusTip && !resultShown && (
        <div
          className="arena-status-tip"
          role="status"
          style={{
            position: 'absolute',
            left: Math.max(8, Math.min(statusTip.x - 115, (tapWRef.current || (typeof window !== 'undefined' ? window.innerWidth : 360)) - 238)),
            top: Math.max(8, statusTip.y - 92),
            width: 230,
            zIndex: 6,
            pointerEvents: 'none',
            background: 'rgba(11, 9, 6, 0.94)',
            color: '#f0dcae',
            border: '1px solid #c9a15a',
            borderRadius: 10,
            padding: '8px 10px',
            fontSize: 13,
            lineHeight: 1.35,
            boxShadow: '0 6px 18px rgba(0, 0, 0, 0.5)',
          }}
        >
          <b style={{ display: 'block', color: '#ffe6a8', marginBottom: 2 }}>{t(`battleScene.statusTip.${statusTip.status}.name`)}</b>
          {t(`battleScene.statusTip.${statusTip.status}.desc`)}
          {statusTip.n > 0 && statusTip.status !== 'stun' && statusTip.status !== 'frozen' && (
            <span style={{ display: 'block', opacity: 0.8, marginTop: 2 }}>{t('battleScene.statusTip.roundsLeft', { n: statusTip.n })}</span>
          )}
        </div>
      )}

      {!firstFrame && !engineError && !resultShown && (
        <div
          className="arena-battle-loading"
          style={{
            position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', gap: 14,
            background: 'radial-gradient(120% 90% at 50% 30%, #1a130c 0%, #0b0806 75%)',
            zIndex: 5, pointerEvents: 'none',
          }}
          aria-live="polite"
        >
          <div className="arena-battle-loading__spinner" aria-hidden />
          <p className="arena-battle-loading__text" style={{ margin: 0 }}>
            {t('battleScene.loading')}
          </p>
        </div>
      )}

      {engineError && !resultShown && (
        <div className="arena-engine-error" style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, background: 'rgba(12,14,20,0.94)', zIndex: 6, padding: 24, textAlign: 'center' }}>
          <p className="arena-engine-error__text" style={{ margin: 0 }}>
            {t('battleScene.engineError')}
          </p>
          <button type="button" className="btn btn-gold arena-engine-error__retry" onClick={retryEngine}>
            ⟳ {t('battleScene.engineRetry')}
          </button>
          <button type="button" className="btn btn-ghost arena-engine-error__back" onClick={onBackToArena || onDone}>
            {backLabel || t('battleScene.backArena')}
          </button>
        </div>
      )}

      {resultShown && !firstFrame && (
        // Итог без анимации (пропуск во время загрузки, сеть не дала листы):
        // закрываем движок, в котором ещё висит кадр прошлого боя.
        <div
          className="arena-battle-backdrop"
          aria-hidden
          style={{ position: 'absolute', inset: 0, background: 'radial-gradient(120% 90% at 50% 30%, #1a130c 0%, #0b0806 75%)' }}
        />
      )}

      {resultShown && (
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

      {!resultShown && (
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
