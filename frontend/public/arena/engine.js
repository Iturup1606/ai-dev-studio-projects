import { ROSTER, BACKGROUNDS, VFX, HERO_CLASS, CLASS_META } from './heroes.js';
import { SHEET_FIT } from './sheet-fit.js';
import { sheetGeom, frameDrawRect } from './sheet-geom.js';

// ── Telegram WebApp + API ──
const TG = window.Telegram?.WebApp;
if (TG) { try { TG.ready(); TG.expand(); TG.setHeaderColor('#0b0806'); TG.setBackgroundColor('#0b0806'); if (TG.disableVerticalSwipes) TG.disableVerticalSwipes(); } catch (e) {} }
const API_BASE = '';
let SESSION_TOKEN = null;
let SERVER_USER_ID = null;
let WINS = 0;

function isTelegram() { return !!(TG && TG.initData); }
function getTelegramUserId() { try { return TG?.initDataUnsafe?.user?.id; } catch(_) { return null; } }

async function apiInit() {
  try {
    const body = { initData: TG?.initData || '', userId: localStorage.getItem('ba_user_id') || undefined };
    const resp = await fetch(API_BASE + '/api/init', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await resp.json();
    if (data.ok) {
      SESSION_TOKEN = data.sessionToken;
      SERVER_USER_ID = data.userId;
      try { localStorage.setItem('ba_user_id', data.userId); } catch(_) {}
      if (data.gameState) {
        if (data.gameState.resources) Object.assign(RESOURCES, data.gameState.resources);
        GOLD = data.gameState.gold ?? RESOURCES.gold;
        GEMS = data.gameState.gems ?? RESOURCES.gems;
        RESOURCES.gold = GOLD; RESOURCES.gems = GEMS;
        LEVELS = data.gameState.levels ?? LEVELS;
        if (data.gameState.buildingLevels) BUILDING_LEVELS = data.gameState.buildingLevels;
        WINS = data.gameState.wins ?? 0;
        if (data.gameState.teamLeft) TEAM.left = data.gameState.teamLeft;
        if (data.gameState.teamRight) TEAM.right = data.gameState.teamRight;
        if (data.gameState.dailyQuests) dailyQuests = data.gameState.dailyQuests;
        if (data.gameState.loginStreak) loginStreak = data.gameState.loginStreak;
        if (data.gameState.lastIncomeTs) lastIncomeTs = data.gameState.lastIncomeTs;
      }
      if (data.profile?.first_name) {
        const el = document.getElementById('pname');
        if (el) el.textContent = data.profile.first_name;
      }
      updateTopbar();
    }
  } catch (e) {
    console.warn('[api] init failed:', e.message);
  }
}

async function apiSave() {
  if (!SESSION_TOKEN) return;
  try {
    syncResFromGold();
    const totalPower = calcTotalPower();
    const gameState = {
      gold: GOLD, gems: GEMS, resources: RESOURCES, levels: LEVELS, buildingLevels: BUILDING_LEVELS,
      wins: WINS, totalPower,
      teamLeft: TEAM.left, teamRight: TEAM.right,
      playerName: document.getElementById('pname')?.textContent || 'Commander',
      dailyQuests, loginStreak, lastIncomeTs,
    };
    await fetch(API_BASE + '/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SESSION_TOKEN }, body: JSON.stringify({ gameState }) });
  } catch (e) {
    console.warn('[api] save failed:', e.message);
  }
}

function calcTotalPower() {
  let power = 0;
  for (const id of TEAM.left.filter(Boolean)) {
    const h = HERO[id]; if (!h) continue;
    const lvl = heroLevel(id);
    const m = heroStatMult(id);
    power += Math.round((h.atk * m + h.hp * m * 0.3 + h.spd * 100) * lvl);
  }
  return power;
}

async function loadLeaderboard() {
  const list = document.getElementById('leaderboardList');
  const hint = document.getElementById('lbHint');
  if (!list) return;
  try {
    const resp = await fetch(API_BASE + '/api/leaderboard');
    const data = await resp.json();
    if (!data.ok || !data.leaderboard?.length) {
      list.innerHTML = '';
      if (hint) hint.textContent = 'No players yet';
      return;
    }
    if (hint) hint.textContent = '';
    list.innerHTML = data.leaderboard.map((e, i) => {
      const rank = i + 1;
      const rankClass = rank <= 3 ? ` top${rank}` : '';
      const meClass = e.userId === SERVER_USER_ID ? ' me' : '';
      const medal = rank === 1 ? '👑' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : rank;
      return `<div class="lb-row"><span class="lb-rank${rankClass}">${medal}</span><span class="lb-name${meClass}">${esc(e.name)}</span><span class="lb-stat">⚔${e.wins || 0}</span><span class="lb-stat lb-power">⚡${e.power || 0}</span></div>`;
    }).join('');
  } catch (e) {
    if (hint) hint.textContent = 'Failed to load';
  }
}

function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

// ── СЦЕНА ────────────────────────────────────────────────────────────────
// Две раскладки поля, выбираются по форме экрана (layoutStage):
//  land — как было: 16:9, команды слева и справа;
//  port — телефон в книжной ориентации: поле уходит вглубь, тройка стоит в три
//         ряда (дальний ряд выше и мельче), под неё нарисованы отдельные карты.
// safe — прямоугольник, который обязан остаться в кадре при любом экране.
const SCENES = {
  land: {
    w: 1280, h: 720, sprite: 390, bg: '',
    left: [{ x: 355, y: 410 }, { x: 255, y: 510 }, { x: 400, y: 610 }],
    right: [{ x: 1015, y: 505 }, { x: 930, y: 400 }, { x: 885, y: 610 }],
    depth: { yBack: 400, yFront: 620, sBack: 0.92, sFront: 1.10 },
    safe: { x0: 105, x1: 1175, y0: 130, y1: 665 },
  },
  // Вертикальное поле: ряды сходятся к горизонту (дальний уже, ближний шире) —
  // так расстановка читается как перспектива, а не как две далёкие колонки.
  // Порядок слотов тот же, что в land: 0 — дальний/средний, 1 — второй, 2 — передний.
  port: {
    w: 1280, h: 2773, sprite: 660, bg: '_v',   // карта 1080×2340 в мировых 1280×2773
    left: [{ x: 305, y: 2160 }, { x: 330, y: 1840 }, { x: 335, y: 2545 }],
    right: [{ x: 975, y: 2160 }, { x: 950, y: 1840 }, { x: 945, y: 2545 }],
    depth: { yBack: 1840, yFront: 2545, sBack: 0.90, sFront: 1.12 },
    // Ширина safe решает масштаб на телефоне (высоты с запасом): 70..1210 давало
    // 0.33 CSS px на единицу — герой ~75 px, верх экрана пустой. 120..1160
    // (команды стоят на x 305..975) — герои крупнее на ~10%, а хвосты и оружие
    // крайних (черепаха спереди слева) ещё не упираются в край (аудит 2026-09).
    safe: { x0: 120, x1: 1160, y0: 900, y1: 2640 },
  },
};
let sceneKey = 'land';
let W = SCENES.land.w, H = SCENES.land.h;
let LEFT_POS = SCENES.land.left, RIGHT_POS = SCENES.land.right;
let DEPTH = SCENES.land.depth;
let SAFE = SCENES.land.safe;
const GROUND_Y = 560;      // линия земли (ноги героев)
let FX_K = 1;   // размеры эффектов относительно базовой сцены (герой 390px)
let SPRITE_H = SCENES.land.sprite;      // высота всего кадра на экране (кадр 400px, тело ~210px)
const BODY_FRAC = 210 / 400;   // задумка листов: тело — 210px кадра 400px
let BODY_ON = SPRITE_H * BODY_FRAC;     // высота тела героя на экране (~205px) — для привязок
function applyScene(key) {
  if (key === sceneKey || !SCENES[key]) return false;
  const s = SCENES[key];
  sceneKey = key; W = s.w; H = s.h; SPRITE_H = s.sprite; BODY_ON = SPRITE_H * BODY_FRAC;
  FX_K = SPRITE_H / SCENES.land.sprite;   // снаряды и вспышки — в масштабе сцены
  LEFT_POS = s.left; RIGHT_POS = s.right; DEPTH = s.depth; SAFE = s.safe;
  cam.x = camTarget.x = W / 2; cam.y = camTarget.y = H / 2; cam.zoom = camTarget.zoom = 1;
  // поворот телефона прямо в бою — переставляем уже созданных бойцов
  for (const u of units) {
    const p = (u.side === 'left' ? LEFT_POS : RIGHT_POS)[u.slot];
    if (!p) continue;
    u.hx = p.x; u.hy = p.y; u.x = p.x; u.y = p.y; u.ox = 0;
  }
  return true;
}
let METEOR_ROT = 0;  // подстройка поворота VFX-метеора
const cvs = document.getElementById('stage');
// Встроенный режим (бой внутри AoB, ?embedded=1): свой город/экономика скрыты,
// бой только по серверному реплею, локальный бой не строится.
const EMBEDDED = (() => { try { return new URLSearchParams(location.search).has('embedded'); } catch (_) { return false; } })();
const ctx = cvs.getContext('2d');
cvs.width = W; cvs.height = H;

// ── ВИДОВОЙ ПРЯМОУГОЛЬНИК ─────────────────────────────────────────────────
// Сцена жёстко 1280×720: герои стоят на x 255…1015, фон нарисован под них —
// двигать нельзя. Но канвас не обязан быть 16:9: подгоняем его под пропорции
// контейнера и рисуем ту же сцену в тех же координатах по центру, а свободные
// поля достраиваем продолжением самого фона (тянем крайние строки картинки).
// Итог: бой занимает весь экран телефона, ничего не съезжает и не обрезается.
// SAFE активной сцены — минимум, который обязан остаться видимым: крайние герои
// по бокам (замерено по альфа-габаритам спрайтов: тело+замах ±0.35…0.5 высоты
// кадра) и головы/ноги по вертикали.
let CW = W, CH = H, offX = 0, offY = 0;
// Сколько CSS-пикселей экрана приходится на единицу сцены (2.1.x, аудит арта).
// В портрете на телефоне сцена ужата до ~0.34, и интерфейс, заданный в мировых
// единицах, становился нечитаемым: полоса HP 31×2.7 px, бейджи статусов 6.8 px.
// drawBars держит по нему минимальные размеры в CSS-пикселях.
let cssPerUnit = 1;
let RENDER_K = 1;   // пикселей канваса на мировую единицу (см. layoutStage)

function layoutStage() {
  const host = cvs.parentElement;
  const cw = Math.max(1, (host && host.clientWidth) || W);
  const chh = Math.max(1, (host && host.clientHeight) || H);
  applyScene(cw / chh < 1.05 ? 'port' : 'land');   // книжный экран → вертикальное поле
  // масштаб — максимальный, при котором SAFE ещё влезает целиком
  const scale = Math.min(cw / (SAFE.x1 - SAFE.x0), chh / (SAFE.y1 - SAFE.y0));
  cssPerUnit = scale;
  CW = Math.round(cw / scale);      // окно в МИРОВЫХ единицах (раскладка, камера, тапы)
  CH = Math.round(chh / scale);
  // Пиксели канваса — по экрану, а не по миру (аудит 2026-09): раньше канвас был
  // CW×CH мировых единиц, т.е. 1 пиксель = 1 единица. На телефоне в портрете
  // это ~2.3 Мп на экран 1.2 Мп (DPR 2) — лишняя заливка и нагрев, а в альбоме
  // и на десктопе — наоборот мыло. Теперь CSS-размер × min(DPR, 2), мир рисуем
  // через setTransform(RENDER_K) — координаты мира не меняются.
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const pw = Math.max(1, Math.round(cw * dpr));
  const ph = Math.max(1, Math.round(chh * dpr));
  RENDER_K = pw / CW;
  if (cvs.width !== pw) cvs.width = pw;
  if (cvs.height !== ph) cvs.height = ph;
  // окно не выпускаем за пределы карты — иначе по краю пойдёт чёрное поле
  let cx = (SAFE.x0 + SAFE.x1) / 2, cy = (SAFE.y0 + SAFE.y1) / 2;
  cx = CW >= W ? W / 2 : Math.min(Math.max(cx, CW / 2), W - CW / 2);
  cy = CH >= H ? H / 2 : Math.min(Math.max(cy, CH / 2), H - CH / 2);
  offX = Math.round(CW / 2 - cx);   // мир → канвас
  offY = Math.round(CH / 2 - cy);
}

// камера (кинематографичный супер), слоу-мо и hit-stop
const cam = { x: W / 2, y: H / 2, zoom: 1 };
const camTarget = { x: W / 2, y: H / 2, zoom: 1 };
let cineT = 0, cineDur = 0, timeScale = 1, hitStop = 0;
// атмосферные частицы (пыль/угли/снежинки)
let motes = [];
function initMotes() {
  motes = [];
  for (let i = 0; i < 46; i++) {
    motes.push({
      x: Math.random() * W, y: Math.random() * H,
      z: 0.35 + Math.random() * 0.9,                 // глубина = размер/скорость/яркость
      drift: (Math.random() - 0.5) * 10, ph: Math.random() * 9,
      front: Math.random() < 0.28,                   // часть — перед героями
    });
  }
}

// ---------- звук (продвинутый синтез WebAudio, без файлов) ----------
// Реалистичные боевые SFX: металлический звон клинка = инхармонические обертона +
// шумовой транзиент («шинг»); удары = свист замаха + звон + низкий панч; всё с реверберацией.
// Во встроенном бою (AoB) звука нет вовсе — решение владельца (2026-09):
// AudioContext не создаётся, все SFX молчат на проверке !actx || muted.
let actx = null, master = null, verbIn = null, muted = EMBEDDED;
function audioOn() {
  if (EMBEDDED) return;
  if (!actx) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      actx = new AC();
      master = actx.createGain(); master.gain.value = 0.55; master.connect(actx.destination);
      const cv = actx.createConvolver();
      const len = Math.floor(actx.sampleRate * 0.4), ib = actx.createBuffer(2, len, actx.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ib.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
      cv.buffer = ib;
      verbIn = actx.createGain(); verbIn.gain.value = 1;
      const vout = actx.createGain(); vout.gain.value = 0.2;
      verbIn.connect(cv); cv.connect(vout); vout.connect(master);
    } catch (e) { return; }
  }
  try { if (actx.state === 'suspended') actx.resume(); } catch(_) {}
}
function T() { return actx.currentTime; }
// осциллятор с огибающей, опц. слайдом частоты и посылом в реверб
function osc(freq, o = {}) {
  if (!actx || muted) return;
  const t = T() + (o.delay || 0), dur = o.dur || 0.2, vol = o.vol == null ? 0.3 : o.vol;
  const n = actx.createOscillator(), g = actx.createGain();
  n.type = o.type || 'sine';
  n.frequency.setValueAtTime(freq, t);
  if (o.detune) n.detune.setValueAtTime(o.detune, t);
  if (o.to) n.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + (o.attack || 0.003));
  g.gain.exponentialRampToValueAtTime(0.0003, t + dur);
  n.connect(g); g.connect(master);
  const s = o.send == null ? 0.25 : o.send;
  if (s > 0 && verbIn) { const sg = actx.createGain(); sg.gain.value = s; g.connect(sg); sg.connect(verbIn); }
  n.start(t); n.stop(t + dur + 0.03);
}
// шум с фильтром/свипом и посылом в реверб
function noise(dur, o = {}) {
  if (!actx || muted) return;
  const t = T() + (o.delay || 0), vol = o.vol == null ? 0.3 : o.vol;
  const nn = Math.floor(actx.sampleRate * dur), buf = actx.createBuffer(1, nn, actx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < nn; i++) d[i] = Math.random() * 2 - 1;
  const src = actx.createBufferSource(); src.buffer = buf;
  const f = actx.createBiquadFilter(); f.type = o.type || 'lowpass'; f.frequency.setValueAtTime(o.freq || 1000, t); f.Q.value = o.q || 0.7;
  if (o.to) f.frequency.exponentialRampToValueAtTime(Math.max(40, o.to), t + dur);
  const g = actx.createGain(); g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + (o.attack || 0.001));
  g.gain.exponentialRampToValueAtTime(0.0004, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  const s = o.send == null ? 0.18 : o.send;
  if (s > 0 && verbIn) { const sg = actx.createGain(); sg.gain.value = s; g.connect(sg); sg.connect(verbIn); }
  src.start(t); src.stop(t + dur + 0.03);
}
// металлический звон: инхармонические партиалы (как у колокола/клинка) + шумовой транзиент
function metal(base, o = {}) {
  if (!actx || muted) return;
  const ratios = o.ratios || [1, 2.76, 5.40, 8.93], dur = o.dur || 0.35, vol = o.vol == null ? 0.26 : o.vol, send = o.send == null ? 0.35 : o.send;
  ratios.forEach((r, i) => osc(base * r, { type: 'sine', dur: dur * (1 - i * 0.12), vol: vol * Math.pow(0.6, i), send, attack: 0.001, delay: o.delay || 0 }));
  noise(0.045, { vol: vol * 0.9, type: 'highpass', freq: 3200, send: send * 0.5, delay: o.delay || 0 });
}
const SFX = {
  hit(crit) {                    // меч по телу/броне: свист замаха + металл-звон + низкий панч
    noise(0.08, { vol: crit ? 0.5 : 0.34, type: 'bandpass', freq: 1800, to: 550, q: 0.9, send: 0.12 });
    metal(crit ? 520 : 420, { dur: crit ? 0.34 : 0.22, vol: crit ? 0.3 : 0.22, ratios: [1, 2.34, 3.9, 5.8], send: 0.3 });
    osc(crit ? 92 : 78, { type: 'sine', dur: 0.12, vol: 0.28, to: 44, send: 0.1 });
  },
  block() {                      // парирование — яркий металлический «тинь» с долгим звоном
    metal(680, { dur: 0.55, vol: 0.32, ratios: [1, 2.76, 5.4, 8.93, 11.3], send: 0.55 });
    noise(0.04, { vol: 0.3, type: 'highpass', freq: 4200, send: 0.3 });
  },
  dodge() { noise(0.16, { vol: 0.15, type: 'bandpass', freq: 1100, to: 3200, q: 1.3, send: 0.2 }); }, // свист мимо
  cast() {                       // выброс заклинания — мерцающий тон + свип
    osc(400, { type: 'triangle', dur: 0.26, vol: 0.13, to: 840, send: 0.4, attack: 0.02 });
    osc(600, { type: 'sine', dur: 0.26, vol: 0.09, to: 1250, detune: 9, send: 0.4 });
    noise(0.2, { vol: 0.11, type: 'bandpass', freq: 700, to: 2600, q: 1.6, send: 0.3 });
  },
  ice() {                        // хрусталь — высокие колокольные партиалы + треск инея
    metal(1400, { dur: 0.42, vol: 0.17, ratios: [1, 2.1, 3.4, 4.7, 6.2], send: 0.5 });
    noise(0.12, { vol: 0.13, type: 'highpass', freq: 5200, send: 0.3 });
  },
  arcaneHit() {                  // тёмный аркан — низкий рёв + инхармонический звон
    osc(180, { type: 'sawtooth', dur: 0.3, vol: 0.16, to: 68, send: 0.4 });
    metal(300, { dur: 0.3, vol: 0.13, ratios: [1, 1.7, 2.9, 4.2], send: 0.4 });
    noise(0.16, { vol: 0.15, type: 'lowpass', freq: 1400, to: 300, send: 0.2 });
  },
  meteor() {                     // взрыв — рёв + бум низа + горячий треск
    noise(0.6, { vol: 0.5, type: 'lowpass', freq: 800, to: 85, q: 0.6, send: 0.4 });
    osc(120, { type: 'sine', dur: 0.5, vol: 0.34, to: 36, send: 0.3 });
    noise(0.25, { vol: 0.2, type: 'highpass', freq: 2200, to: 400, send: 0.2, delay: 0.02 });
  },
  thunder() {                    // молния — резкий треск разряда + раскат грома
    noise(0.06, { vol: 0.45, type: 'highpass', freq: 4000, send: 0.2 });
    noise(0.5, { vol: 0.32, type: 'lowpass', freq: 1200, to: 120, q: 0.7, send: 0.45, delay: 0.03 });
    osc(90, { type: 'sawtooth', dur: 0.4, vol: 0.18, to: 40, send: 0.3, delay: 0.03 });
  },
  heal() {                       // тёплый перезвон-аккорд с мягкой атакой
    [523, 659, 784].forEach((f, i) => osc(f, { type: 'sine', dur: 0.6, vol: 0.1, attack: 0.04, send: 0.5, delay: i * 0.05 }));
    osc(1046, { type: 'triangle', dur: 0.5, vol: 0.06, attack: 0.05, send: 0.5, delay: 0.12 });
  },
  superCast() {                  // мощный «риз» — нарастающий шум + низкий свип вверх + удар в конце
    noise(0.5, { vol: 0.32, type: 'bandpass', freq: 300, to: 3000, q: 1, send: 0.4 });
    osc(80, { type: 'sawtooth', dur: 0.55, vol: 0.2, to: 300, send: 0.3 });
    metal(400, { dur: 0.5, vol: 0.2, send: 0.5, delay: 0.35 });
  },
  death() {                      // тяжёлое падение + нисходящий стон
    osc(240, { type: 'sawtooth', dur: 0.6, vol: 0.2, to: 48, send: 0.4 });
    noise(0.5, { vol: 0.26, type: 'lowpass', freq: 1200, to: 140, send: 0.3 });
    osc(70, { type: 'sine', dur: 0.4, vol: 0.24, to: 30, send: 0.2, delay: 0.05 });
  },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => osc(f, { type: 'triangle', dur: 0.42, vol: 0.18, attack: 0.01, send: 0.5, delay: i * 0.11 })); },
  lose() { [392, 330, 262, 196].forEach((f, i) => osc(f, { type: 'sine', dur: 0.5, vol: 0.18, send: 0.4, delay: i * 0.16 })); },
};

// ---------- загрузка изображений ----------
// Версия файла в адресе (?v=хэш содержимого). Карту вписывает в index.html
// сборка (vite-плагин arenaAssetVersions). С версией Vercel отдаёт лист с
// годовым кэшем: бой с уже виденным героем не ходит в сеть даже за 304, а
// раньше /arena/ шёл с max-age=0 и каждый бой перепроверял каждый лист.
// Без карты (dev) адрес как есть.
const ASSET_VER = (typeof window !== 'undefined' && window.BA_ASSET_VER) || {};
function assetUrl(src) {
  const v = ASSET_VER[src];
  return v ? `${src}${src.includes('?') ? '&' : '?'}v=${v}` : src;
}
// Потолок ожидания картинки: без него обрыв сети на загрузке держал бой на
// заставке вечно. По таймауту — null (рисуем без листа); докачается позже —
// кладём в IMG сами, следующий кадр подхватит.
const IMG_TIMEOUT_MS = 10000;
function loadImg(src) {
  return new Promise((res) => {
    const im = new Image();
    let settled = false;
    const timer = setTimeout(() => { if (!settled) { settled = true; res(null); } }, IMG_TIMEOUT_MS);
    im.onload = () => {
      clearTimeout(timer);
      if (settled) { IMG[src] = im; return; }
      settled = true; res(im);
    };
    im.onerror = () => { clearTimeout(timer); if (!settled) { settled = true; res(null); } };
    im.src = assetUrl(src);
  });
}
// Общая загрузка на лист: прогрев (warmHeroes) и старт боя (preloadHeroes)
// раньше качали и декодировали один и тот же лист дважды — IMG заполняется
// только ПОСЛЕ декода, и второй вызов не видел идущую загрузку.
const IMG_PENDING = new Map();
function loadImgShared(src) {
  let p = IMG_PENDING.get(src);
  if (!p) {
    p = loadImg(src).finally(() => IMG_PENDING.delete(src));
    IMG_PENDING.set(src, p);
  }
  return p;
}

const IMG = {}; // src -> Image|null

// БЫСТРЫЙ старт: грузим только фоны и эффекты. Спрайты героев — НЕ всем ростером
// (было ~54 героя ≈ ~50 МБ до старта, отсюда долгая загрузка), а только
// участникам боя через preloadHeroes().
// Общая (одна на страницу) загрузка фонов и VFX. Ждать её обязаны ВСЕ входы в
// бой: без неё магические шары, взрывы и лечение просто не рисуются
// (drawSheetFrame молча выходит, если картинки ещё нет), а фон подменяется
// заливкой. На телефоне по WiFi это секунды — там и было видно «эффектов нет».
let corePreloadP = null;
function preloadCore() {
  if (!corePreloadP) {
    const srcs = new Set(Object.values(BACKGROUNDS));
    for (const v of Object.values(VFX)) if (v.src) srcs.add(v.src);
    corePreloadP = Promise.all([...srcs].map(async (s) => { IMG[s] = await loadImg(s); }));
  }
  return corePreloadP;
}
async function preload() { await preloadCore(); }

/**
 * ОБЯЗАТЕЛЬНОЕ ЯДРО КОНКРЕТНОГО БОЯ (2.1.x).
 *
 * preloadCore ждёт ВСЁ: четыре фона (0.8 МБ) и все 23 эффекта (2.9 МБ) —
 * 3.7 МБ до первого кадра, хотя в бою участвуют шесть героев и десяток
 * эффектов. Отсюда чёрный экран на телефоне: движок уже показан, а качает
 * ещё мегабайты.
 *
 * Ждём ровно то, что этот бой нарисует: фон текущей ориентации, эффекты по
 * fxType/статусам ИЗ САМОГО ЛОГА и супер-лист каждого участника. Остальное
 * догружается в фоне — к следующему бою оно уже в кэше.
 *
 * Почему не «просто ничего не ждать»: без листа эффекта drawSheetFrame молча
 * выходит, и игрок видит бой без взрывов и лечения (жалоба «эффектов нет»,
 * из-за неё ядро когда-то и сделали блокирующим). Здесь эффекты те же — их
 * просто меньше.
 */
function bgSrcsForNow() {
  // Вертикальную карту ждём ВСЕГДА: и телефон, и ПК (телефонная колонка)
  // рисуют поле SCENES.port. Раньше ориентацию мерили по канвасу, а в ещё
  // скрытом iframe он 0×0 → «альбом» → грузилась только альбомная карта,
  // вертикальная во встроенном бою не приезжала вовсе (остатка ядра там нет),
  // и бой шёл на растянутой альбомной — «другой фон» (баг 2026-09-13).
  // Альбомную добавляем, только если сцена сейчас действительно land.
  const srcs = [BACKGROUNDS[bgKey + '_v'] || BACKGROUNDS[bgKey]];
  if (sceneKey === 'land') srcs.push(BACKGROUNDS[bgKey]);
  return [...new Set(srcs.filter(Boolean))];
}

function vfxSrcsForBattle(ids, log) {
  const names = new Set(['shield', 'heal']);       // щит и лечение рисуются в любом бою
  for (const ev of log || []) {
    const f = FXTYPE_SHEET[ev && ev.fxType]; if (f) names.add(f[0]);
    const a = STATUS_AURA[ev && ev.statusApply]; if (a) names.add(a[0]);
  }
  for (const id of ids || []) {
    const cfg = HERO_FX[id] || THEME_SHEET[SUPER_THEME[id]] || THEME_SHEET.holy;
    if (cfg && cfg.b) names.add(cfg.b);
  }
  return [...names].map((n) => VFX[n] && VFX[n].src).filter(Boolean);
}

/** Ждём только нужное этому бою. Остаток ядра — отдельно, ПОСЛЕ первого кадра. */
async function preloadBattleCore(ids, log) {
  const must = [...new Set([...bgSrcsForNow(), ...vfxSrcsForBattle(ids, log)])];
  // !IMG[s], а не !(s in IMG): лист, не пришедший прошлый раз (null), пробуем снова.
  await Promise.all(must.filter((s) => !IMG[s]).map(async (s) => { IMG[s] = await loadImg(s); }));
}

/**
 * Догрузка остатка ядра — в простое и только после первого кадра.
 *
 * Раньше остаток стартовал сразу после обязательного набора и отбирал канал у
 * спрайтов участников, которые ещё качались: на телефоне это и есть разница
 * между «бой пошёл» и «бой пошёл через пять секунд». К следующему бою всё
 * равно окажется в кэше — торопиться некуда.
 */
function preloadCoreRestIdle() {
  // Встроенный бой (AoB): остаток ядра не нужен — каждый бой ждёт ровно свой
  // фон и эффекты из лога, а лишние ~105 МБ декода в живущем iframe — риск,
  // что iOS выгрузит WebView (аудит 2026-09).
  if (EMBEDDED) return;
  const go = () => { preloadCore().catch(() => {}); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 8000 });
  else setTimeout(go, 2000);
}

// Догрузка спрайтов конкретных героев (6 участников боя) — только не в кэше.
// Подошва героя: сколько пустых строк под ногами в кадре листа. Раньше движок
// брал константу 17 px, но у листов реально 5–15 — все герои проваливались в
// землю. Меряем по альфе один раз на героя при загрузке его спрайтов.
const FOOT_PAD = {};
function measureFootPad(h) {
  const sh = h && h.sheets && h.sheets.idle;
  const img = sh && IMG[sh.src];
  if (!img || h.id in FOOT_PAD) return;
  try {
    // первый кадр в полном логическом размере (у обрезанного листа — ячейка на своём смещении)
    const fg = sheetGeom(sh, img);
    const c = document.createElement('canvas');
    c.width = Math.round(fg.fw); c.height = Math.round(fg.fh);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, fg.cw, fg.ch, fg.ox, fg.oy, fg.cw, fg.ch);
    const scan = Math.min(c.height, 90);
    const d = g.getImageData(0, c.height - scan, c.width, scan).data;
    for (let y = scan - 1; y >= 0; y--) {
      for (let x = 0; x < c.width; x++) {
        if (d[((y * c.width + x) << 2) + 3] > 30) { FOOT_PAD[h.id] = scan - 1 - y; return; }
      }
    }
    FOOT_PAD[h.id] = 17;
  } catch (_) { FOOT_PAD[h.id] = 17; }
}

// Блокирующе ждём только то, без чего нельзя показать первый кадр: стойку idle
// (+портрет). attack и super догружаются В ФОНЕ сразу после неё: drawUnit без
// листа атаки рисует петлю стойки, sheetOf отдаёт super → attack, а тайминги
// удара без листа берут запасную длительность. Старт ждёт 6 стоек (~1.5 МБ)
// вместо стоек + атак (~3.2 МБ): на мобильной сети это вдвое быстрее первый кадр.
// attack ставится в очередь раньше super — он нужен с первого хода.
async function preloadHeroes(ids) {
  const srcs = new Set();
  const deferred = new Set();
  for (const id of ids || []) {
    const h = HERO[id]; if (!h) continue;
    if (h.portrait) srcs.add(h.portrait);
    const sh = h.sheets || {};
    if (sh.idle) srcs.add(sh.idle.src);
    else if (sh.attack) srcs.add(sh.attack.src);   // без стойки рисовать нечего — ждём атаку
  }
  for (const k of ['attack', 'super']) {
    for (const id of ids || []) {
      const s = HERO[id] && HERO[id].sheets && HERO[id].sheets[k];
      if (s && !srcs.has(s.src)) deferred.add(s.src);
    }
  }
  await Promise.all([...srcs].filter((s) => !IMG[s]).map(async (s) => { IMG[s] = (await loadImgShared(s)) || IMG[s] || null; }));
  for (const id of ids || []) measureFootPad(HERO[id]);
  for (const s of deferred) {
    if (IMG[s]) continue;
    loadImgShared(s).then((im) => { IMG[s] = im; }).catch(() => {});
  }
}

// Вытеснение кэша спрайтов (фикс накопительного зависания). Персистентный iframe
// держит IMG живым между боями — это by design для ПОВТОРНЫХ участников, но в
// PvP/арене/картах каждый бой приводит НОВЫХ врагов, и их листы оседали навсегда.
// Оставляем ядро (фоны + VFX) и спрайты участников текущего боя, остальное чистим.
function coreImgSrcs() {
  const s = new Set(Object.values(BACKGROUNDS));
  for (const v of Object.values(VFX)) if (v && v.src) s.add(v.src);
  return s;
}
function evictImgExcept(ids, log) {
  // Встроенный бой: из эффектов держим только нужные ЭТОМУ бою (по логу) —
  // остальные чистим, как спрайты прошлых соперников. Повторно они придут из
  // HTTP-кэша (годовой immutable по хэшу) за миллисекунды декода.
  const keep = EMBEDDED ? new Set([...Object.values(BACKGROUNDS), ...vfxSrcsForBattle(ids, log)]) : coreImgSrcs();
  for (const id of ids || []) {
    const h = HERO[id]; if (!h) continue;
    if (h.portrait) keep.add(h.portrait);
    if (h.sheets) for (const k of ['idle', 'attack', 'super']) if (h.sheets[k]) keep.add(h.sheets[k].src);
  }
  for (const key of Object.keys(IMG)) if (!keep.has(key)) delete IMG[key];
  // Перекрашенные копии эффектов (щиты/ауры/ульты под цвет героя) — полноразмерные
  // канвасы по 2–6 МБ на пару «эффект × цвет». Кэш рос с каждым новым составом и
  // не чистился ничем: через 4–5 боёв это сотни МБ, и загрузка боя тормозила.
  // Пересобираются лениво при первом показе.
  for (const key of Object.keys(themeSheetCache)) delete themeSheetCache[key];
  for (const key of Object.keys(shieldTintCache)) delete shieldTintCache[key];
}

/**
 * Прогрев спрайтов до нажатия «В бой»: AoB присылает состав, пока игрок ещё
 * смотрит экран этажа. К моменту старта картинки уже в IMG — бой открывается
 * мгновенно. Ошибки глушим: прогрев не должен ломать вход в бой.
 */
function warmHeroes(ids) {
  // Встроенный бой не тянет всё ядро (23 эффекта + 4 фона ≈ 105 МБ в декоде):
  // свой фон и эффекты из лога бой дождётся сам (preloadBattleCore).
  if (!EMBEDDED) preloadCore().catch(() => {});
  preloadHeroes(ids).catch(() => {});
}

// ---------- расстановка 3v3 ----------
// Координаты обеих раскладок живут в SCENES (см. верх файла): порядок слотов
// прежний — malachar → средний, infernal (топор) → задний (мельче из-за
// глубины), chronarch → передний.

// ---------- боевые юниты ----------
let units = [];
let round = 1;
let speed = 1;
let over = false, winner = null, overT = 0;
// ── РЕПЛЕЙ серверного лога (детерминизм: визуал = серверный исход) ──
// curTi — индекс текущего хода (лента очереди строится от него по логу);
// ultSeen — герои, уже показавшие полную кинематику ульты в этом бою;
// skillNames — переводы skillNameKey от хоста (у движка своего i18n нет).
const REPLAY = { on: false, turns: [], ti: 0, curTi: -1, idMap: {}, winner: null, ultSeen: new Set(), skillNames: {} };
// Короткие подписи на канвасе. У движка нет своего i18n, поэтому хост
// (ArenaBattleView) передаёт их вместе с реплеем в локали игрока; без них
// (старый фронт, локальный бой) — английские по умолчанию.
const TXT_DEFAULT = {
  counter: 'COUNTER', weak: 'WEAKNESS', riposte: 'RIPOSTE',
  stun: 'STUNNED', frozen: 'FROZEN', sleep: 'ASLEEP', delay: 'DELAYED', skip: 'SKIP',
  victory: 'VICTORY', defeat: 'DEFEAT', draw: 'DRAW',
  // раньше зашиты английским мимо перевода (аудит 2026-09)
  round: 'ROUND', super: 'SUPER', dodge: 'DODGE', block: 'BLOCK',
  immune: 'IMMUNE', dispel: 'DISPEL', shield: 'SHIELD',
};
let TXT = { ...TXT_DEFAULT };
function setReplayStrings(s) {
  TXT = { ...TXT_DEFAULT };
  if (!s || typeof s !== 'object') return;
  for (const k of Object.keys(TXT_DEFAULT)) {
    if (typeof s[k] === 'string' && s[k].trim()) TXT[k] = s[k].trim().slice(0, 24);
  }
}
function mapServerStatus(s) {
  // silence/blind/haste раньше обнулялись — до движка они не доходили вообще, и
  // эти эффекты в бою были невидимы. Теперь проходят как есть: ниже у каждого
  // свои иконка и цвет, а на исход они не влияют (в реплее всё решает лог).
  // Метка (2026-09-13) — свой бейдж и подсказка, а не «уязвимость».
  const M = { freeze: 'frozen', anti_heal: 'wither', dot: 'burn', buff_crit: 'buff' };
  return (s in M) ? M[s] : s;
}
// Контроль с пропуском хода (имена движка). Их срок — не раунды, а пропуски.
// Сон (2026-09-13) — пропуск хода, как стан; сервер снимает его первым ударом.
const CC_SKIP = new Set(['stun', 'frozen', 'sleep']);
// Начало хода реплея: снять статусы, чей серверный срок истёк (exp ≤ раунда —
// сервер держит статус, пока expiresRound > round). Актор, который РЕАЛЬНО
// действует, уже не под контролем: сервер не дал бы ему ход при остатке
// пропусков, так что его stun/freeze-бейдж гасим. Статусы без exp (старый
// лог без round) не трогаем — прежнее поведение.
function replayExpireStatuses(r, actorU) {
  for (const u of units) {
    if (!u.status.length) continue;
    u.status = u.status.filter((s) => {
      if (CC_SKIP.has(s.type)) return u !== actorU;
      return !(s.exp > 0 && r >= s.exp);
    });
  }
}
// Имена, порядок, КД, цели и статусы способностей арены генерируются из
// серверного каталога (shared/heroes-config.json → scripts/sync-arena-roster.mjs,
// дрейф ловит src/utils/arenaRosterSync.test.js). Прежняя пометка «196/196
// совпадают» была неверной: у 38 из 54 героев второй навык на арене был чужим.
// Сравниваем в нижнем регистре, без внешних пробелов и с одним видом апострофа,
// чтобы правка регистра или типографики в каталоге не роняла эффект молча.
function normSkillName(s) { return String(s || '').replace(/[‘’ʼ`]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase(); }
// Слот навыка из ключа перевода сервера: heroSkill.<heroId>.<slot>.name.
// Слоты 1–3 — abilities[0..2] (3 — ульта), тот же порядок, что у генератора.
function slotFromSkillKey(key) {
  const m = /\.(\d)\.name$/.exec(String(key || ''));
  return m ? Number(m[1]) : 0;
}
function pickReplayAbility(at, isSuper, actionType, skillName, skillNameKey) {
  const abs = (at.def && at.def.abilities) || [];
  // ГЛАВНОЕ: берём ту способность, которую применил сервер. Пока выбирали по
  // порядку, Storm Herald на «Chain Lightning» (vfx storm — молния сверху)
  // всегда получал первую урончащую — «Glaive Discharge» с vfx melee, то есть
  // махал глефой. Так у 20 героев, у которых на разных навыках разные эффекты.
  const want = normSkillName(skillName);
  if (want) {
    const exact = abs.find((a) => normSkillName(a.name) === want);
    if (exact) return exact;
  }
  // Имя не нашлось (переименование в каталоге раньше, чем пересобран ростер) —
  // слот из skillNameKey всё равно указывает на нужную способность.
  const slot = slotFromSkillKey(skillNameKey);
  if (slot >= 1 && slot <= 3 && abs.length === 3 && abs[slot - 1]) return abs[slot - 1];
  if (isSuper) return abs.find((a) => a.ult) || abs[abs.length - 1] || null;
  if (actionType === 'buff' || actionType === 'support' || actionType === 'heal' || actionType === 'revive') return abs.find((a) => a.mult === 0) || abs[0] || null;
  return abs.find((a) => !a.ult && a.mult > 0) || abs[0] || null;
}
// Стихия эффекта, которую присылает сервер (fxType), — в лист движка. Раньше
// поле игнорировалось целиком: сервер сообщал «молния», а на экране не было
// ничего похожего. physical/ultimate опущены намеренно — там уже играют взмах
// и супернова, второй эффект поверх только мешал бы.
const FXTYPE_SHEET = {
  fire: ['fx_fire', null], ice: ['fx_burst', null], lightning: ['fx_spark', null],
  water: ['fx_water', null], wind: ['fx_wind', null], poison: ['fx_poison', null],
  earth: ['fx_quake', null], nature: ['fx_nature', null],
  holy: ['fx_fire', '#ffe066'], dark: ['fx_burst', '#9a6ae0'],
  arcane: ['fx_burst', '#b06aff'], curse: ['fx_debuffaura', '#c060ff'],
  heal: ['fx_heal', null], shield: ['fx_buffaura', '#9fd8ff'], buff: ['fx_strength', null],
};
// Аура под статус: дебафф — фиолетово-розовое кольцо в цвет статуса, бафф —
// свой лист. Без этого статус в реплее появлялся только бейджем над HP.
const STATUS_AURA = {
  shield: ['fx_buffaura', null], fortify: ['fx_mana', null], regen: ['fx_heal', null],
  buff: ['fx_strength', null], rage: ['fx_strength', null], immune: ['fx_buffaura', '#ffe9a8'],
  evasion: ['fx_wind', null], haste: ['fx_wind', null], thorns: ['fx_nature', null],
};
function applyReplayEvent(u, tgt, ev) {
  // Ярость после события — прямо из серверного лога (attackerRage/targetRage),
  // по id бойца: карточки HUD показывают заряд ульты без своей копии правил.
  const ra = REPLAY.idMap[ev.attackerId], rt = REPLAY.idMap[ev.targetId];
  if (ra && ev.attackerRage != null && Number.isFinite(Number(ev.attackerRage))) ra.ragePts = Number(ev.attackerRage);
  if (rt && ev.targetRage != null && Number.isFinite(Number(ev.targetRage))) rt.ragePts = Number(ev.targetRage);
  if (!tgt) return;
  const topY = tgt.y - BODY_ON * 0.95;
  const raw = Math.round(ev.damage || 0);
  const dmg = Math.max(0, raw);
  const isSuper = /super|ultimate|mythic/.test(ev.actionType || '');
  if (ev.kind === 'dodge') { floaters.push({ x: tgt.x, y: topY, vy: -55, life: 1, dodge: true }); SFX.dodge(); return; }
  // Пропуск хода по контролю: 4% всех событий боя, и до сих пор он выглядел
  // просто как «герой постоял». Теперь над ним висит STUNNED.
  if (ev.kind === 'skip') {
    // Причина пропуска — настоящая: раньше любой пропуск (заморозка, Void Clock)
    // подписывался STUNNED. Берём контроль из события, иначе — тот, что висит
    // на юните (старый лог без statusApply), и только потом общее «пропуск».
    const ccNow = mapServerStatus(ev.statusApply) || ((tgt.status.find((s) => CC_SKIP.has(s.type)) || {}).type);
    const why = ev.actionType === 'mythic_delay' ? 'delay' : (ccNow === 'frozen' ? 'frozen' : (ccNow === 'stun' ? 'stun' : (ccNow === 'sleep' ? 'sleep' : 'skip')));
    floaters.push({ x: tgt.x, y: topY, vy: -50, life: 1, skipWhy: why });
    // Пропуск по контролю съедает один пропуск у ВСЕХ stun/freeze цели (сервер
    // гасит их совместно). statusDuration пропуска — остаток ДО этого хода, он
    // авторитетнее нашего счётчика. Без этого бейдж висел до смерти/диспела.
    // Void Clock (mythic_delay) — не контроль, статусы не трогает.
    if (ev.actionType === 'skip') {
      const cc = mapServerStatus(ev.statusApply);
      tgt.status = tgt.status.filter((s) => {
        if (!CC_SKIP.has(s.type)) return true;
        const before = (s.type === cc && ev.statusDuration > 0) ? ev.statusDuration : (s.skips != null ? s.skips : 1);
        s.skips = before - 1;
        return s.skips > 0;
      });
    }
    return;
  }
  // Воскрешение: сервер поднимает павшего с HP из лога. Раньше ставился только
  // hp, а юнит оставался в состоянии 'dead' с alpha 0 — невидимым до конца боя.
  if (ev.kind === 'revive') {
    if (tgt.hp <= 0) reviveUnit(tgt, 0);   // визуал и живое состояние; HP ниже — из лога
    if (ev.targetHpLeft != null) tgt.hp = Math.max(1, Math.round(ev.targetHpLeft));
    if (!tgt._srvHp && tgt.hp > (tgt.maxhp || 0)) tgt.maxhp = tgt.hp;
    tgt.hpShown = tgt.hp;
    return;
  }
  // Снятие баффов: сервер помечает удар флагом, движок его не читал — снятые
  // баффы продолжали висеть бейджами до конца их срока.
  if (ev.dispelledBuffs && tgt.hp > 0) {
    tgt.status = tgt.status.filter((s) => !BUFF_STATUSES.has(s.type));
    floaters.push({ x: tgt.x, y: topY - 30, vy: -46, life: 1, dispel: true });
    spawnAura(tgt, 'fx_debuffaura', 0.7, '#ff5aa0');
  }
  // ЛЕЧЕНИЕ. Сервер шлёт его как отрицательный damage, а Math.max(0, …) выше
  // обнулял число — игрок видел, как полоска HP молча подрастает, и спрашивал,
  // сколько же восполнилось. Теперь цифра и зелёное кольцо на месте.
  if (raw < 0) {
    const healed = -raw;
    floaters.push({ x: tgt.x + (Math.random() * 2 - 1) * 12, y: topY, vy: -58, life: 1, dmg: healed, heal: true });
    // Перелечение героя ушло в щит-запас (сервер 13.09, shieldGain): щит на
    // 2 хода и цифра щита рядом с цифрой лечения.
    const shieldGain = Number(ev.shieldGain) || 0;
    if (shieldGain > 0 && tgt.hp > 0) {
      addShield(tgt, shieldGain, 2);
      floaters.push({ x: tgt.x + 22, y: topY - 20, vy: -48, life: 1, shield: true, dmg: shieldGain });
    }
    spawnHealFx(tgt);
    SFX.heal();
  }
  // Стихия эффекта с сервера — поверх всего остального.
  const fxSheet = FXTYPE_SHEET[ev.fxType];
  if (fxSheet && tgt.hp > 0) spawnAura(tgt, fxSheet[0], isSuper ? 0.95 : 0.75, fxSheet[1]);
  // Щит-запас героя (сервер 13.09): часть удара или весь удар съел щит. Без
  // этого удар, целиком ушедший в щит, не показывал ничего — ни цифры, ни щита.
  const absorbedByShield = Number(ev.absorbed) || 0;
  if (absorbedByShield > 0) {
    floaters.push({ x: tgt.x + 22, y: topY - 20, vy: -48, life: 1, shield: true, dmg: absorbedByShield });
  }
  if (ev.shieldBroken && Array.isArray(tgt.status)) {
    tgt.status = tgt.status.filter((s) => s.type !== 'shield');
  }
  if (dmg > 0) {
    // Крит и тик ожога/яда сервер помечает отдельным kind, а рисовались они
    // одинаковыми красными цифрами: крит не отличался от обычного удара, а
    // урон по времени выглядел так, будто кто-то бьёт незаметно.
    const isDot = ev.kind === 'dot' || ev.actionType === 'status_tick';
    const isCrit = ev.kind === 'crit';
    const f = { x: tgt.x + (Math.random() * 2 - 1) * 16, y: topY, vy: -60, life: 1, dmg };
    // Рикошет навыка (5/9 ур.) — вдвое слабее основного удара: рисуем мельче и
    // со стрелкой, чтобы его не принимали за «навык бьёт слабо».
    if (ev.isSplash) f.splash = true;
    if (isDot) {
      f.dot = true;
      // dotType — доминирующий источник тика с сервера; без него (старый лог)
      // — прежняя догадка по fxType/statusApply.
      const dt0 = ev.dotType;
      if (dt0 === 'burn' || ev.fxType === 'fire') f.fire = true;
      else if (dt0 === 'bleed' || ev.fxType === 'physical' || mapServerStatus(ev.statusApply) === 'bleed') f.blood = true;
      else if (dt0 === 'poison') f.poison = true;
    } else if (isCrit) f.crit = true;
    else f.super = isSuper;
    // Контра и слабость: сервер помечал удар (+18% / ×1.35), а на экране это
    // была обычная цифра — игрок не видел, зачем собирал отряд против врага.
    // isWeakness — новое поле; без него (старый лог) обе идут как «контра».
    const weak = !isDot && !!ev.isWeakness;
    const ctr = !isDot && !weak && !!(ev.roleCounter || ev.isCounter);
    if (weak) f.weak = true; else if (ctr) f.roleCtr = true;
    floaters.push(f);
    if (weak || ctr) floaters.push({ x: tgt.x, y: topY - 44, vy: -42, life: 1, tag: weak ? 'weak' : 'counter' });
    // Ответ на уклонение (counterOnDodge) — подпись над тем, кто отвечает.
    if (ev.isRiposte && u) floaters.push({ x: u.x, y: u.y - BODY_ON * 1.05, vy: -42, life: 1, tag: 'riposte' });
    // Тик по времени бьёт не ударом: без замаха, тряски и отброса.
    if (!isDot) {
      tgt.hurt = 0.25; tgt.flash = 0.18;
      spawnImpact(tgt.x, tgt.y - BODY_ON * depthScale(tgt.hy) * 0.5, { big: isSuper, crit: isCrit, color: HIT_COLOR[u.def.id] || '#ffffff' });
      // Крит в реплее должен ощущаться, как в своей симуляции: микро-стоп
      // кадра 50 мс и тряска сильнее обычного удара.
      shake = Math.max(shake, isSuper ? 14 : (isCrit ? 7 : 3));
      if (isSuper || isCrit) haptic(isSuper ? 'heavy' : 'medium');
      if (isCrit) hitStop = Math.max(hitStop, 0.05);
      const away = (tgt.x >= u.x ? 1 : -1); tgt.ox = (tgt.ox || 0) + away * (isSuper ? 26 : (isCrit ? 17 : 9));
      if (u.role === 'melee') SFX.hit(isSuper);
    } else {
      tgt.flash = 0.12;
    }
  }
  // авторитетный HP с сервера
  if (ev.targetHpLeft != null) tgt.hp = Math.max(0, Math.round(ev.targetHpLeft));
  else if (dmg > 0) tgt.hp = Math.max(0, tgt.hp - dmg);
  // «Храповик» максимума нужен только старому пути: без серверного maxHp наш
  // максимум мог оказаться меньше абсолюта из лога. С hpById шкала уже верная.
  if (!tgt._srvHp && ev.targetHpLeft != null && tgt.hp > (tgt.maxhp || 0)) tgt.maxhp = tgt.hp;
  // Пропуск хода уходит в ветку skip выше, поэтому здесь statusApply — всегда
  // новое наложение.
  if (ev.statusApply) {
    const st = mapServerStatus(ev.statusApply);
    if (st && tgt.hp > 0) {
      // Щиту обязателен запас поглощения: drawShieldAuras рисует барьер только
      // при amt > 0. Реплей ставил статус без amt — поэтому в бою пропали
      // защитные круги (в собственной симуляции движка щит создаётся через
      // addShield с объёмом). Урон в реплее берётся из серверного лога
      // (targetHpLeft), так что это число — чисто визуальное и на исход не влияет.
      const amt = st === 'shield'
        ? (Number(ev.shieldAmount) || Math.round((tgt.maxhp || 0) * 0.12) || 1)
        : undefined;
      addStatus(tgt, st, ev.statusDuration || 2, amt);
      // Срок — в СЕРВЕРНЫХ раундах: tickStatuses (счётчик n) в реплее не
      // вызывается, и бейдж жил до смерти/диспела, а оглушённый «бил». Сервер
      // держит статус, пока expiresRound (= раунд + длительность) > раунда;
      // stun/freeze — пока есть пропуски (снимает ветка skip / свой ход).
      // Нет round в логе (старый формат) — срока нет, прежнее поведение.
      // Для stun/freeze сервер кладёт в statusDuration итоговый remainingSkips
      // (после затухания), а statusDurationApplied — лишь масштаб по уровню.
      const s = tgt.status.find((x) => x.type === st);
      if (s && CC_SKIP.has(st)) {
        const k = Number(ev.statusDuration) || 0;
        if (k > 0) s.skips = Math.max(s.skips || 0, k);
      } else if (s && ev.round > 0) {
        const dur = Number(ev.statusDurationApplied) || Number(ev.statusDuration) || 0;
        // +1 — как на сервере с 13.09 (statuses.js newExpires): статус «на N
        // ходов» живёт N раундов после наложения, а не N−1.
        if (dur > 0) s.exp = Math.max(s.exp || 0, ev.round + dur + 1);
      }
      // Аура под статус. Дебафф красим в его же цвет из STATUS_COLOR, чтобы
      // ожог, яд и проклятие отличались друг от друга не только бейджем.
      const aura = STATUS_AURA[st];
      if (aura) spawnAura(tgt, aura[0], 0.8, aura[1]);
      else if (DEBUFFS.has(st)) spawnAura(tgt, 'fx_debuffaura', 0.7, STATUS_COLOR[st] || '#c060ff');
    }
  }
  // Остальные статусы события (аудит 2026-09-13). Бафф на нескольких союзников
  // сервер пишет ОДНОЙ записью: главный — в statusApply, полный список — в
  // appliedStatuses (у каждого свой targetId). Дебаффы behavior-пути
  // (кровотечение, поджог, уязвимость, проклятие, иссушение…) — в
  // behaviorStatuses. Движок читал только statusApply: щит «всему отряду» был
  // виден на одном герое из трёх, а кровотечения и поджоги с ударов — никогда.
  if (Array.isArray(ev.appliedStatuses)) {
    for (const s of ev.appliedStatuses) {
      if (!s || !s.type || s.type === 'cleanse' || s.type === 'dispel') continue;
      const who = (s.targetId && REPLAY.idMap[s.targetId]) || null;
      if (!who || (who === tgt && s.type === ev.statusApply)) continue;
      replayAddStatus(who, s.type, Number(s.duration) || 0, ev);
    }
  }
  if (Array.isArray(ev.behaviorStatuses) && tgt.hp > 0) {
    ev.behaviorStatuses.forEach((type, i) => {
      if (!type || type === ev.statusApply) return;
      const d = Array.isArray(ev.behaviorDurations) ? Number(ev.behaviorDurations[i]) || 0 : 0;
      replayAddStatus(tgt, type, d || 2, ev);
    });
  }
}
// Статус из списка события: бейдж, срок в серверных раундах и аура — как у
// statusApply выше. Контроль с пропуском хода сюда не идёт: его пропуски
// ведёт statusApply и ветка skip.
function replayAddStatus(u, serverType, dur, ev) {
  const st = mapServerStatus(serverType);
  if (!st || !u || u.hp <= 0 || CC_SKIP.has(st)) return;
  const amt = st === 'shield' ? (Math.round((u.maxhp || 0) * 0.12) || 1) : undefined;
  addStatus(u, st, dur || 2, amt);
  const s = u.status.find((x) => x.type === st);
  // +1 — как на сервере с 13.09 (statuses.js newExpires). Пропуски хода exp
  // не читают (replayExpireStatuses снимает их по ходу актора).
  if (s && ev.round > 0 && dur > 0) s.exp = Math.max(s.exp || 0, ev.round + dur + 1);
  const aura = STATUS_AURA[st];
  if (aura) spawnAura(u, aura[0], 0.8, aura[1]);
  else if (DEBUFFS.has(st)) spawnAura(u, 'fx_debuffaura', 0.7, STATUS_COLOR[st] || '#c060ff');
}
// Активные действия задают «ход» героя (выпад + анимация). Пассивки, тики
// статусов и реакции (шипы/вампиризм/обман смерти/мификовые проки) не рисуют
// отдельную атаку — их события применяются в рамках текущего хода (по HP из
// лога), чтобы визуал совпадал с сервером без лишних дёрганий.
// revive — тоже ход донора: сервер пишет его ДО лечения того же навыка, и как
// «реактивное» оно цеплялось к ходу предыдущего бойца (враг «стрелял» в павшего,
// а тот вставал на чужом ударе). Так воскрешение и лечение — один ход донора.
const REPLAY_ACTIVE = new Set(['attack', 'aoe', 'ultimate', 'power', 'support', 'hybrid', 'buff', 'heal', 'revive']);
// Пропуск хода и тики статусов в начале раунда — не реакции на удар, а свои
// моменты боя. Прикреплённые к ходу предыдущего бойца, они срабатывали в миг
// ЕГО удара: цифра ожога вылетала у чужой цели, «оглушён» — посреди чужой
// атаки. Теперь это отдельные короткие такты (beat) без замаха.
function replayBeatOf(ev) {
  if (ev.kind === 'skip' || ev.actionType === 'skip' || ev.actionType === 'mythic_delay') return 'skip';
  if (ev.actionType === 'status_tick') return 'tick';
  return null;
}
// Такт: события применяются сразу, на своих юнитах, без анимации атаки.
function playReplayBeat(turn) {
  for (const ev of turn.events) {
    const tgt = REPLAY.idMap[ev.targetId];
    if (tgt) applyReplayEvent(REPLAY.idMap[ev.attackerId] || tgt, tgt, ev);
  }
}
// Отображаемое имя навыка хода: перевод skillNameKey от хоста (монстры и
// боссы), иначе серверное имя. «Доп. удар» — служебная метка, не навык.
function replaySkillLabel(turn) {
  const ev = (turn.events || []).find((e) => e.skillName && e.skillName !== 'Доп. удар');
  if (!ev) return { name: null, keyed: null };
  const keyed = (ev.skillNameKey && REPLAY.skillNames[ev.skillNameKey]) || null;
  return { name: keyed || ev.skillName, keyed };
}
// Лента очереди в реплее — по СЛЕДУЮЩИМ ходам лога, а не по локальной
// скорости арены: сервер ходит в своём порядке, и лента врала «кто следующий».
function replayTurnSeq(max) {
  const seq = [];
  for (let i = Math.max(0, REPLAY.curTi); i < REPLAY.turns.length && seq.length < max; i++) {
    const tn = REPLAY.turns[i];
    if (tn.beat === 'tick') continue;              // тик — не ход бойца
    const u = REPLAY.idMap[tn.attackerId];
    if (u && u.hp > 0) seq.push(u);
  }
  return seq;
}
function buildReplayTurns(log) {
  const turns = [];
  for (const ev of (log || [])) {
    const beat = replayBeatOf(ev);
    if (beat) {
      // Тики одного раунда подряд — один такт: все цифры встают разом.
      const prev = turns[turns.length - 1];
      if (beat === 'tick' && prev && prev.beat === 'tick' && prev.round === ev.round) prev.events.push(ev);
      else turns.push({ beat, active: false, attackerId: ev.attackerId, round: ev.round, actionType: ev.actionType, events: [ev] });
      continue;
    }
    const active = REPLAY_ACTIVE.has(ev.actionType);
    const last = turns[turns.length - 1];
    if (active) {
      if (last && last.active && last.attackerId === ev.attackerId && last.round === ev.round) last.events.push(ev);
      else turns.push({ active: true, attackerId: ev.attackerId, round: ev.round, actionType: ev.actionType, skillName: ev.skillName, events: [ev] });
    } else if (last) {
      last.events.push(ev);              // реактивное/тик — к текущему ходу
    } else {
      turns.push({ active: true, attackerId: ev.attackerId, round: ev.round, actionType: ev.actionType, skillName: ev.skillName, events: [ev] });
    }
  }
  return turns;
}
// Ключ активного реплея: фронт шлёт его повторно, пока не получит ack
// (ba:battleStarted) — дубликаты одного и того же реплея не должны
// перезапускать бой посреди показа.
// Формат серверного лога, который понимает этот движок (= BATTLE_LOG_VERSION в
// backend/combat-engine.js на момент правки реплея). Поднимать вместе с сервером.
const ENGINE_LOG_VERSION = 1;
let activeReplayKey = null;
let activeReplayNonce = null;   // эхом в ba:battleEnded — хост отличает свой бой от чужого
let replayLoading = false;
async function launchReplay(payload) {
  const { teamL, teamR, idsL = [], idsR = [], log = [], winner: w, speed: sp } = payload || {};
  const clean = (a) => (Array.isArray(a) ? a : String(a || '').split(',')).map((s) => String(s).trim()).filter(Boolean).filter((id) => HERO[id]).slice(0, 3);
  const L = clean(teamL), R = clean(teamR);
  if (!L.length || !R.length) return false;
  // Ключ боя — nonce, который фронт выдаёт каждому бою. Раньше ключом был состав
  // + длина лога + победитель, а REPLAY.on после конца боя не сбрасывается: новый
  // бой теми же героями с той же длиной лога (повтор этажа, реванш) молча
  // отбрасывался как «уже идёт», фронт висел на заставке и через 30 с пересоздавал
  // движок — со всеми кэшами. Без nonce (старый фронт) — прежний ключ.
  const nonce = (payload && payload.nonce) || null;
  const replayKey = nonce ? `n:${nonce}` : JSON.stringify([L, R, log.length, w || null]);
  if (replayKey === activeReplayKey && (replayLoading || REPLAY.on)) {
    // Переотправка ТОГО ЖЕ боя (цикл доставки фронта): подтверждаем снова — ack
    // мог потеряться, а без него фронт считает движок мёртвым.
    try { window.parent && window.parent !== window && window.parent.postMessage({ type: 'ba:battleStarted', replay: true, nonce }, '*'); } catch (_) {}
    if (!replayLoading) {
      try { window.parent && window.parent !== window && window.parent.postMessage({ type: 'ba:battleFirstFrame', nonce }, '*'); } catch (_) {}
    }
    return true;
  }
  activeReplayKey = replayKey;
  activeReplayNonce = nonce;
  replayLoading = true;
  // ack для ArenaBattleView — СРАЗУ, до тяжёлой прогрузки спрайтов: реплей
  // принят, переотправки прекращаются, watchdog фронта разоружается. Иначе на
  // медленной сети ack после мегабайт листов приходил позже watchdog'а и фронт
  // убивал здоровый, просто ещё качающийся движок. nonce эхом отличает
  // подтверждение этого реплея от ack предыдущего боя.
  try { window.parent && window.parent !== window && window.parent.postMessage({ type: 'ba:battleStarted', replay: true, nonce: (payload && payload.nonce) || null }, '*'); } catch (_) {}
  if (sp) setSpeed(sp);                          // скорость игрока приходит вместе с реплеем
  TEAM.left = [L[0] || null, L[1] || null, L[2] || null];
  TEAM.right = [R[0] || null, R[1] || null, R[2] || null];
  // Фикс зависания (2.0.27): освобождаем кэш IMG от листов прошлых боёв ДО
  // прогрузки этого — иначе декодированные спрайты всех прежних противников
  // (~215 МБ RAW за бой) копятся в персистентном iframe навсегда и через 2-3 боя
  // вкладка встаёт. Ядро (фоны/VFX) и спрайты участников этого боя сохраняются.
  evictImgExcept([...L, ...R], log);
  // Ждём ровно то, что нарисует ЭТОТ бой: фон текущей ориентации, эффекты из
  // его лога и спрайты шести участников. Остальное ядро едет фоном.
  await Promise.all([preloadBattleCore([...L, ...R], log), preloadHeroes([...L, ...R])]);
  // Пока грузились спрайты, пришёл следующий бой — этот устарел, не перебиваем.
  if (activeReplayKey !== replayKey) return true;
  audioOn(); showView('battle'); restart();     // строит юнитов, сбрасывает бой
  resumeLoop();                                  // встроенный движок спал до реплея
  // Первый кадр готов — фронт снимает заставку загрузки (иначе он не отличает
  // «движок качает спрайты» от «движок сломался» и держит чёрный экран).
  try { window.parent && window.parent !== window && window.parent.postMessage({ type: 'ba:battleFirstFrame', nonce: (payload && payload.nonce) || null }, '*'); } catch (_) {}
  preloadCoreRestIdle();                        // остальное ядро — уже не мешая бою
  // карта combatantId → юнит (по стороне и порядку)
  const LU = units.filter((u) => u.side === 'left');
  const RU = units.filter((u) => u.side === 'right');
  REPLAY.idMap = {};
  idsL.forEach((cid, i) => { if (LU[i]) REPLAY.idMap[cid] = LU[i]; });
  idsR.forEach((cid, i) => { if (RU[i]) REPLAY.idMap[cid] = RU[i]; });
  // HP в серверной шкале: лог шлёт абсолютный targetHpLeft, а makeUnit строил
  // максимум из статов арены × уровень из localStorage — полоска и командная
  // шкала показывали чужую долю. Нет данных (старый фронт/сервер) — _srvHp не
  // ставим, и applyReplayEvent держит прежний «храповик» максимума.
  const hpById = (payload && payload.hpById) || null;
  if (hpById) {
    for (const cid in REPLAY.idMap) {
      const u = REPLAY.idMap[cid], s = hpById[cid];
      const mx = s && Number(s.maxHp);
      if (!(mx > 0)) continue;
      u.maxhp = Math.round(mx);
      u.hp = Math.max(0, Math.min(u.maxhp, Math.round(Number.isFinite(Number(s.hp)) ? Number(s.hp) : mx)));
      u.hpShown = u.hp;
      u._srvHp = true;
    }
  }
  // Цена ульты в ярости (serializeSide → rageCost): карточка героя в HUD горит,
  // когда ярость из лога дошла до неё. Нет данных (старый сервер) — без полоски.
  const rageById = (payload && payload.rageById) || null;
  // Карточка сборника (арт, маска и рамка по редкости) — пути только свои, с '/'.
  const cardById = (payload && payload.cardById) || null;
  const okSrc = (s) => typeof s === 'string' && /^\/images\/[\w./-]+$/.test(s);
  for (const cid in REPLAY.idMap) {
    const u = REPLAY.idMap[cid], r = rageById && rageById[cid], c = cardById && cardById[cid];
    u.ragePts = 0;
    u.rageCost = r && Number(r.cost) > 0 ? Number(r.cost) : 0;
    u.cardSrc = c && okSrc(c.card) ? { card: c.card, frame: okSrc(c.frame) ? c.frame : null, mask: okSrc(c.mask) ? c.mask : null } : null;
    u.cardCanvas = null; u._cardLoading = false;
  }
  // Подписи и переводы имён навыков — от хоста; мусор отсекаем по типу/длине.
  setReplayStrings(payload && payload.strings);
  REPLAY.skillNames = {};
  const sn = payload && payload.skillNames;
  if (sn && typeof sn === 'object') {
    for (const k in sn) if (typeof sn[k] === 'string' && sn[k].trim()) REPLAY.skillNames[k] = sn[k].trim().slice(0, 40);
  }
  REPLAY.ultSeen = new Set();
  REPLAY.curTi = -1;
  REPLAY.turns = buildReplayTurns(log);
  REPLAY.ti = 0;
  REPLAY.winner = w || null;
  REPLAY.on = true;
  replayLoading = false;
  return true;
}
const floaters = []; // всплывающие числа урона
const impacts = []; // эффекты попадания
const projectiles = []; // снаряды магов
let shake = 0;
let statusHits = [];    // мировые рамки бейджей статусов (для тапа-тултипа)
let viewX = W / 2, viewY = H / 2, viewZoom = 1, viewSX = 0, viewSY = 0;  // снимок камеры этого кадра

// цвет эффекта под каждого героя
const HIT_COLOR = {
  frostmourne: '#8fe3ff', chronarch: '#c77bff', infernal: '#ff9a3c', aeon: '#b58cff',
  malachar: '#b98cff', helena: '#ff6a6a', ocean: '#6fe3d2', stormherald: '#7ab8ff',
  warlord: '#5fb8e0', reaper: '#b060ff', sovereign: '#d24aa0', soulbinder: '#5fe0a0', crusher: '#8fb4e0', dawnguard: '#ffd24a', ember: '#ff7a3c', naga: '#4fd4e6', tempest: '#a9e0ff', blade: '#7fe6d0',
  glacia: '#8fe3ff', lich: '#a24bff', magma: '#ff7a2c', plague: '#8fd94a',
  pharaoh: '#ffc040', thornweaver: '#5fe880', arachnid: '#b060ff',
  frostclaw: '#80d4ff', inferno: '#ff4020',
  timewarden: '#d4a020', shadowpaw: '#ff8030', ironwolf: '#8090c0',
  lunara: '#c080ff', stoneshell: '#40a080', duskblade: '#c070a0',
  lionheart: '#ffd040', voidreaper: '#8040c0', starweaver: '#60b0e0', grimhorn: '#d4a040',
  celestial: '#ffe066',
  silverwind: '#6fe3d2', reeftide: '#4fd4e6', cinderhorn: '#ff7a3c', dawnacolyte: '#ffd24a', brassram: '#d4a040', duskthorn: '#8fd94a', frostleopard: '#8fe3ff', stonehoof: '#d4a040', dustcobra: '#ffc040', briarback: '#5fe880', stormstone: '#a9c0e0',
  dragonlord: '#ff5a2a', tempestgod: '#7fb8ff', chaos: '#b060ff', phoenix: '#ff8a3c', gaia: '#7fe27f',
  gravemaw_colossus_prime: '#d0a840', morvella_blood_eclipse: '#7fd94a', tharos_abyssal_leviathan: '#7ab8ff',
};
// точечная подгонка экранного размера отдельных героев (1 = как есть).
// Боссы крупнее нарочно. Остальные — выравнивание роста: лист стойки
// должен занимать ~0.49 кадра (union всех кадров), коэффициент = 0.49 / замер.
// stoneshell: был ×1.25 при заливке 0.52 → на поле ~0.65 кадра, на треть выше всех.
const HERO_SCALE = {
  gravemaw_colossus_prime: 1.5, morvella_blood_eclipse: 1.38, tharos_abyssal_leviathan: 1.5,
  stoneshell: 0.94,
  aeon: 0.79, gaia: 0.84, tempestgod: 0.87, chaos: 0.89, inferno: 0.89, dawnacolyte: 0.89, duskthorn: 0.89,
  briarback: 0.89, stonehoof: 0.9, dustcobra: 0.9, stormstone: 0.9, duskblade: 0.91, cinderhorn: 0.91,
  timewarden: 0.92, ironwolf: 0.92, voidreaper: 0.92, grimhorn: 0.92, silverwind: 0.92, frostleopard: 0.92,
  phoenix: 0.92, frostclaw: 0.93, starweaver: 0.93, reeftide: 0.93, lunara: 0.94, celestial: 0.94,
  dragonlord: 0.94, lionheart: 0.95, brassram: 0.95,
};
// названия супер-навыков (для баннера)
const SKILL_NAME = {
  helena: 'BLESSING OF LIGHT', ocean: 'CLEAVING WAVE', frostmourne: 'ICE EXECUTION',
  malachar: 'DARK HEALING', infernal: 'INFERNAL FURY', chronarch: 'METEOR STORM', aeon: 'ETERNAL REWIND',
  naga: 'GREAT MAELSTROM', tempest: 'STORM HARVEST', blade: 'BLADE VORTEX',
  glacia: 'ICE STORM', lich: 'SOUL NOVA', magma: 'ERUPTION', plague: 'PANDEMIC',
  pharaoh: "PHARAOH'S WRATH", thornweaver: 'OVERGROWTH', arachnid: 'DEATH WEAVE',
  frostclaw: 'ARCTIC ANNIHILATION', inferno: 'HELLSTORM',
  timewarden: 'TEMPORAL COLLAPSE', shadowpaw: 'EMBER REND', ironwolf: 'MOONFALL',
  lunara: 'LUNAR ECLIPSE', stoneshell: 'EARTHSHATTER', duskblade: 'SOUL HARVEST',
  lionheart: 'DIVINE JUDGMENT', voidreaper: 'ANNIHILATION', starweaver: 'STARFALL NOVA', grimhorn: 'RAMPAGE',
  celestial: 'CELESTIAL CATACLYSM',
  dragonlord: 'EVERFLAME CATACLYSM', tempestgod: 'HEAVEN’S VERDICT', chaos: 'THE UNMAKING', phoenix: 'UNDYING REBIRTH', gaia: 'WORLD-TREE ASCENDANT',
  gravemaw_colossus_prime: 'TECTONIC RIFT', morvella_blood_eclipse: 'PLAGUE ECLIPSE', tharos_abyssal_leviathan: 'GLACIAL CATACLYSM',
};
// баннер названия навыка + вспышка экрана при супере
let banner = null, superFlash = 0, superFlashColor = '#ffffff';

// ============================================================
//  СИГНАТУРНЫЙ СУПЕР-ЭФФЕКТ — свой красивый эффект на каждого героя
// ============================================================
// Тема эффекта на героя. Задаёт палитру + вид частиц супер-взрыва.
const SUPER_THEME = {
  // ядро ростера
  helena: 'holy', stormherald: 'lightning', ocean: 'water', frostmourne: 'ice',
  malachar: 'bone', infernal: 'fire', chronarch: 'void', warlord: 'quake', aeon: 'star',
  reaper: 'shadow', sovereign: 'blood', soulbinder: 'bone', crusher: 'ice',
  dawnguard: 'holy', ember: 'fire', naga: 'water', tempest: 'lightning',
  blade: 'wind', glacia: 'ice', lich: 'bone', magma: 'fire', plague: 'poison',
  // эпические
  pharaoh: 'sand', thornweaver: 'nature', arachnid: 'void', frostclaw: 'ice',
  inferno: 'fire', timewarden: 'time',
  shadowpaw: 'shadow', ironwolf: 'moon', lunara: 'moon', stoneshell: 'quake',
  duskblade: 'blood', lionheart: 'holy', voidreaper: 'void', starweaver: 'star',
  grimhorn: 'quake', celestial: 'star',
  silverwind: 'wind', reeftide: 'water', cinderhorn: 'fire', dawnacolyte: 'holy', brassram: 'quake', duskthorn: 'poison', frostleopard: 'ice', stonehoof: 'quake', dustcobra: 'sand', briarback: 'nature', stormstone: 'quake',
  dragonlord: 'fire', tempestgod: 'lightning', chaos: 'void', phoenix: 'fire', gaia: 'nature',
  gravemaw_colossus_prime: 'quake', morvella_blood_eclipse: 'poison', tharos_abyssal_leviathan: 'ice',
};
// Палитры тем: c0 — яркое ядро, c1 — основной цвет, c2 — глубокая тень, ring — кольцо, kind — глиф частиц.
const SUPER_PAL = {
  fire:      { c0: '#fff2c8', c1: '#ff6a2a', c2: '#7a1500', ring: '#ffb347', kind: 'ember' },
  ice:       { c0: '#eafaff', c1: '#7fd8ff', c2: '#1b5a8a', ring: '#bff0ff', kind: 'snow' },
  void:      { c0: '#f0d8ff', c1: '#b06aff', c2: '#2a0a4a', ring: '#d3a3ff', kind: 'orb' },
  holy:      { c0: '#fffdf0', c1: '#ffd65a', c2: '#a06a10', ring: '#ffe9a8', kind: 'ray' },
  nature:    { c0: '#f0ffe0', c1: '#7fe08a', c2: '#1c5a2a', ring: '#c6ffb8', kind: 'leaf' },
  blood:     { c0: '#ffdede', c1: '#ff3a52', c2: '#5a0810', ring: '#ff8a98', kind: 'drop' },
  lightning: { c0: '#f2fbff', c1: '#9fe0ff', c2: '#2b6aa0', ring: '#dff4ff', kind: 'spark' },
  sand:      { c0: '#fff4d0', c1: '#e0b060', c2: '#7a5216', ring: '#ffdd9a', kind: 'grain' },
  moon:      { c0: '#f4f8ff', c1: '#bcd0ff', c2: '#3a4a80', ring: '#dfe8ff', kind: 'crescent' },
  star:      { c0: '#ffffff', c1: '#bcd4ff', c2: '#4a5aa0', ring: '#e6ecff', kind: 'star' },
  poison:    { c0: '#eaffc0', c1: '#9bd94a', c2: '#2e5a12', ring: '#cdf58a', kind: 'spore' },
  shadow:    { c0: '#e6d8ff', c1: '#8a5ad0', c2: '#1a0a3a', ring: '#c0a0ff', kind: 'wisp' },
  water:     { c0: '#eafbff', c1: '#4aa8e0', c2: '#0a3a6a', ring: '#bfe6ff', kind: 'drop' },
  quake:     { c0: '#f0e2c0', c1: '#c08a44', c2: '#4a2e12', ring: '#e0c090', kind: 'rock' },
  bone:      { c0: '#f0fff2', c1: '#7fe0b0', c2: '#1c5a44', ring: '#c8ffe0', kind: 'wisp' },
  wind:      { c0: '#eafff9', c1: '#6fe3d2', c2: '#166a5a', ring: '#c0fff2', kind: 'blade' },
  time:      { c0: '#fff6d8', c1: '#e0c860', c2: '#5a4a10', ring: '#ffe9a8', kind: 'star' },
};
// цвет защитного барьера по стихии героя: вода/лёд — голубой, огонь/демоны/кровь — красный, и т.д.
const SHIELD_COLOR = {
  water: '#3aa0ff', ice: '#7fd8ff', lightning: '#6fe0ff', wind: '#5fe0cf', moon: '#9fc0ff', star: '#bcd0ff',
  fire: '#ff5a3a', blood: '#ff3550', void: '#b06aff', shadow: '#9a6ae0',
  holy: '#ffd24a', sand: '#e6c060', quake: '#d9a24a', nature: '#6fe07a', poison: '#9bd94a', bone: '#7fe0b0',
};
function shieldHexOf(u) { return SHIELD_COLOR[SUPER_THEME[u.def.id]] || '#7fbfff'; }
// Готовый анимированный спрайт-взрыв под каждую тему: берём лицензированные листы
// VFX.fireball (тёплый взрыв) / VFX.ice (морозный) и перекрашиваем в цвет стихии,
// сохраняя яркость (blend 'color') и маску прозрачности. Кэшируем один раз.
const THEME_SHEET = {
  // прямые craftpix-эффекты своего цвета
  fire:      { b: 'fx_fire' },
  ice:       { b: 'fx_burst' },      // синий взрыв-кристалл
  lightning: { b: 'fx_spark' },
  wind:      { b: 'fx_wind' },
  water:     { b: 'fx_water' },
  poison:    { b: 'fx_poison' },
  nature:    { b: 'fx_nature' },
  quake:     { b: 'fx_quake' },      // наземный разлом/взрыв
  // перекрашенные под стихию (blend 'color' сохраняет яркость)
  sand:      { b: 'fx_quake',  t: '#e0c060' },
  void:      { b: 'fx_burst',  t: '#b06aff' },
  shadow:    { b: 'fx_burst',  t: '#9a6ae0' },
  blood:     { b: 'fx_fire',   t: '#ff3040' },
  holy:      { b: 'fx_fire',   t: '#ffe066' },
  moon:      { b: 'fx_burst',  t: '#a8c4ff' },
  star:      { b: 'fx_burst',  t: '#c8d8ff' },
  bone:      { b: 'fx_burst',  t: '#7fe0b0' },
  time:      { b: 'fx_burst',  t: '#e6cc55' },
};
// Персональный супер-эффект под каждого ЭПИКА (приоритет над темой) — подобран под ульт героя.
const HERO_FX = {
  pharaoh:    { b: 'fx_dust' },                        // Pharaoh's Wrath — песчаная буря
  thornweaver:{ b: 'fx_nature' },                      // Overgrowth — природа
  arachnid:   { b: 'fx_poison', t: '#b06aff' },        // Death Weave — ядовитая паутина (фиолет)
  frostclaw:  { b: 'fx_burst' },                       // Arctic Annihilation — ледяной взрыв
  inferno:    { b: 'fx_fire' },                        // Hellstorm — огонь
  timewarden: { b: 'fx_burst', t: '#e6cc55' },         // Temporal Collapse — золотая хроно-энергия
  shadowpaw:  { b: 'fx_slash', t: '#ff8030' },         // Ember Rend — огненные когти
  ironwolf:   { b: 'fx_burst', t: '#a8c4ff' },         // Moonfall — лунный
  lunara:     { b: 'fx_burst', t: '#c080ff' },         // Lunar Eclipse — фиолетовая луна
  stoneshell: { b: 'fx_quake' },                       // Earthshatter — наземный разлом
  duskblade:  { b: 'fx_slash', t: '#ff3040' },         // Soul Harvest — кровавая коса
  lionheart:  { b: 'fx_fire',  t: '#ffe066' },         // Divine Judgment — золотой свет
  voidreaper: { b: 'fx_slashx', t: '#8040c0' },        // Annihilation — пустотная коса
  starweaver: { b: 'fx_burst', t: '#dfe8ff' },         // Starfall Nova — звёздно-белый
  grimhorn:   { b: 'fx_nuke' },                        // Rampage — гигантский взрыв
  celestial:  { b: 'fx_burst', t: '#fff0b0' },         // Celestial Judgment — небесное сияние
  dragonlord: { b: 'fx_flame', t: '#ff5a2a' },         // Everflame Cataclysm — драконье пламя
  tempestgod: { b: 'fx_burst', t: '#7fb8ff' },         // Heaven's Verdict — грозовой разряд
  chaos:      { b: 'fx_nuke',  t: '#b060ff' },         // The Unmaking — пустотный взрыв
};
const themeSheetCache = {};
function buildTintCanvas(baseImg, hex) {
  const c = document.createElement('canvas'); c.width = baseImg.width; c.height = baseImg.height;
  const g = c.getContext('2d');
  g.drawImage(baseImg, 0, 0);
  g.globalCompositeOperation = 'color';       // яркость спрайта + оттенок/насыщенность стихии
  g.fillStyle = hex; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-in';  // вернуть исходную маску прозрачности
  g.drawImage(baseImg, 0, 0);
  return c;
}
function getSuperSheet(id, theme) {
  const cfg = HERO_FX[id] || THEME_SHEET[theme] || THEME_SHEET.holy;   // персональный эффект эпика > тема
  const base = VFX[cfg.b]; if (!base) return null;
  const baseImg = IMG[base.src]; if (!baseImg) return null;
  if (!cfg.t) return base;                    // без перекраски — родной лист
  const key = cfg.b + '|' + cfg.t;
  if (!themeSheetCache[key]) themeSheetCache[key] = { img: buildTintCanvas(baseImg, cfg.t), cols: base.cols, rows: base.rows, frames: base.frames };
  return themeSheetCache[key];
}
// перекрашенный пузырь-барьер под цвет стихии героя (кэш по hex)
const shieldTintCache = {};
function getTintedShield(hex) {
  const base = VFX.shield, img = base && IMG[base.src]; if (!img) return null;
  if (!shieldTintCache[hex]) shieldTintCache[hex] = { img: buildTintCanvas(img, hex), cols: base.cols, rows: base.rows, frames: base.frames };
  return shieldTintCache[hex];
}
// перекрашенная аура (buff/heal/debuff) под цвет — кэш по имени|hex
function getTintedAura(name, hex) {
  const base = VFX[name], img = base && IMG[base.src]; if (!img) return base || null;
  if (!hex) return base;
  const key = name + '|' + hex;
  if (!shieldTintCache[key]) shieldTintCache[key] = { img: buildTintCanvas(img, hex), cols: base.cols, rows: base.rows, frames: base.frames };
  return shieldTintCache[key];
}

const superNovae = [];
function spawnSuperNova(u, tgts) {
  const th = SUPER_THEME[u.def.id]; if (!th) return;
  const pal = SUPER_PAL[th] || SUPER_PAL.holy;
  const pts = (tgts && tgts.length) ? tgts : [u];
  const cx = pts.reduce((s, t) => s + t.x, 0) / pts.length;
  const cy = pts.reduce((s, t) => s + t.y, 0) / pts.length;
  const rings = [{ delay: 0 }, { delay: 0.12 }, { delay: 0.24 }];
  const parts = [];
  for (let i = 0; i < 42; i++) parts.push({   // восходящий столб частиц
    burst: false, x0: (Math.random() * 2 - 1) * 92, vy: 130 + Math.random() * 280, grav: 130,
    amp: 6 + Math.random() * 24, sw: 3 + Math.random() * 5, ph: Math.random() * 7,
    size: 2 + Math.random() * 4.6, delay: Math.random() * 0.4, life: 0.5 + Math.random() * 0.55,
    spin: (Math.random() * 2 - 1) * 6, seed: Math.random(),
  });
  for (let i = 0; i < 28; i++) {              // радиальный выброс из ядра
    const ang = Math.random() * Math.PI * 2;
    parts.push({ burst: true, ang, sp: 170 + Math.random() * 280, grav: 240,
      size: 2 + Math.random() * 4.2, delay: Math.random() * 0.14, life: 0.45 + Math.random() * 0.45,
      spin: (Math.random() * 2 - 1) * 9, seed: Math.random() });
  }
  superNovae.push({ cx, cy, pal, kind: pal.kind, sheet: getSuperSheet(u.def.id, th), t: 0, dur: 1.05, rings, parts });
  superFlash = Math.max(superFlash, 0.5); superFlashColor = pal.c1;
  shake = Math.max(shake, 14);
}
function updateSuperNovae(dt) {
  for (const n of superNovae) n.t += dt;
  for (let i = superNovae.length - 1; i >= 0; i--) if (superNovae[i].t >= superNovae[i].dur) superNovae.splice(i, 1);
}
// маленький глиф частицы в текущей системе координат (уже additive)
function drawNovaGlyph(kind, s, pal, rot, a, seed) {
  ctx.rotate(rot);
  switch (kind) {
    case 'snow': {   // снежинка-астериск
      ctx.strokeStyle = hexA(pal.c0, a); ctx.lineWidth = Math.max(0.8, s * 0.28); ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(-s, 0); ctx.lineTo(s, 0); ctx.stroke(); }
      break;
    }
    case 'spark': case 'blade': {   // короткая молния / клинок-росчерк
      ctx.strokeStyle = hexA(pal.c0, a); ctx.lineWidth = Math.max(1, s * 0.4); ctx.lineCap = 'round';
      ctx.beginPath();
      if (kind === 'blade') { ctx.arc(0, 0, s * 1.4, -0.7, 0.7); }
      else { ctx.moveTo(-s, -s); ctx.lineTo(s * 0.2, 0); ctx.lineTo(-s * 0.2, s * 0.3); ctx.lineTo(s, s); }
      ctx.stroke();
      break;
    }
    case 'star': case 'ray': {   // искра-звёздочка (крест из лучей)
      ctx.strokeStyle = hexA(pal.c0, a); ctx.lineWidth = Math.max(0.8, s * 0.24); ctx.lineCap = 'round';
      const L = s * 1.7;
      ctx.beginPath(); ctx.moveTo(-L, 0); ctx.lineTo(L, 0); ctx.moveTo(0, -L); ctx.lineTo(0, L); ctx.stroke();
      ctx.fillStyle = hexA(pal.c0, a); ctx.beginPath(); ctx.arc(0, 0, s * 0.5, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'crescent': {   // полумесяц
      ctx.fillStyle = hexA(pal.c1, a); ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath(); ctx.arc(s * 0.55, -s * 0.2, s * 0.92, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      break;
    }
    case 'leaf': {   // лепесток/лист (повёрнутый эллипс)
      ctx.fillStyle = hexA(pal.c1, a); ctx.beginPath(); ctx.ellipse(0, 0, s * 1.4, s * 0.6, 0, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'grain': case 'rock': {   // песчинка / камень (повёрнутый квадрат)
      ctx.fillStyle = hexA(seed < 0.5 ? pal.c1 : pal.ring, a); ctx.fillRect(-s, -s, s * 2, s * 2);
      break;
    }
    case 'spore': {   // спора-пузырёк (кольцо)
      ctx.strokeStyle = hexA(pal.c1, a); ctx.lineWidth = Math.max(0.8, s * 0.32);
      ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = hexA(pal.c0, a * 0.7); ctx.beginPath(); ctx.arc(0, 0, s * 0.4, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'orb': {   // сфера пустоты — светлая с тёмным нимбом
      ctx.fillStyle = hexA(pal.c1, a); ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = hexA(pal.c0, a); ctx.beginPath(); ctx.arc(-s * 0.25, -s * 0.25, s * 0.45, 0, Math.PI * 2); ctx.fill();
      break;
    }
    default: {   // ember / drop / wisp — светящаяся капля
      ctx.fillStyle = hexA(seed < 0.5 ? pal.c0 : pal.c1, a);
      ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill();
      break;
    }
  }
}
function drawSuperNovae() {
  for (const n of superNovae) {
    const k = n.t / n.dur, env = Math.sin(Math.min(1, k) * Math.PI), P = n.pal;
    const cx = n.cx, cy = n.cy - BODY_ON * 0.2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 1) свечение на земле (эллипс перспективы)
    const gr = (150 + 200 * k);
    let g = ctx.createRadialGradient(cx, cy, 4, cx, cy, gr);
    g.addColorStop(0, hexA(P.c1, env * 0.55)); g.addColorStop(0.5, hexA(P.c2, env * 0.35)); g.addColorStop(1, hexA(P.c1, 0));
    ctx.globalAlpha = 1; ctx.fillStyle = g;
    ctx.save(); ctx.translate(cx, cy); ctx.scale(1, 0.42); ctx.beginPath(); ctx.arc(0, 0, gr, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    // 2) расходящиеся кольца ударной волны
    for (const r of n.rings) {
      const lt = Math.max(0, n.t - r.delay); if (lt <= 0) continue;
      const rk = lt / (n.dur - r.delay); if (rk >= 1) continue;
      const rr = 30 + 360 * rk, ra = (1 - rk) * 0.9;
      ctx.globalAlpha = ra; ctx.strokeStyle = P.ring; ctx.lineWidth = 7 * (1 - rk) + 1.2;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1, 0.42); ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    // 3) готовый анимированный спрайт-взрыв в цвете стихии — по центру тела героя
    const coreY = cy - BODY_ON * 0.5;
    if (n.sheet) {
      const sf = Math.min(0.999, k / 0.72);
      const sa = k < 0.62 ? 0.95 : Math.max(0, 1 - (k - 0.62) / 0.38) * 0.95;
      if (sa > 0.02) drawSheetFrame(n.sheet, cx, coreY, 300 + 120 * k, sf, 0, sa, 'lighter');
    }
    // 4) ядро-вспышка
    if (env > 0) {
      const cr = 92 * (0.5 + k * 0.7);
      let cg = ctx.createRadialGradient(cx, coreY, 2, cx, coreY, cr);
      cg.addColorStop(0, hexA(P.c0, env * 0.95)); cg.addColorStop(0.4, hexA(P.c1, env * 0.6)); cg.addColorStop(1, hexA(P.c1, 0));
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, coreY, cr, 0, Math.PI * 2); ctx.fill();
    }
    // 5) тематические частицы
    for (const p of n.parts) {
      const lt = Math.max(0, n.t - p.delay); if (lt <= 0) continue;
      const pk = lt / p.life; if (pk >= 1) continue;
      let x, y;
      if (p.burst) {
        x = cx + Math.cos(p.ang) * p.sp * lt;
        y = coreY + Math.sin(p.ang) * p.sp * lt * 0.55 + p.grav * lt * lt;
      } else {
        x = cx + p.x0 + Math.sin(lt * p.sw + p.ph) * p.amp;
        y = cy - p.vy * lt + p.grav * lt * lt;
      }
      const a = (1 - pk) * (0.6 + 0.4 * Math.sin(lt * 11 + p.ph));
      if (a <= 0.02) continue;
      const s = p.size * (1 - pk * 0.4);
      ctx.save(); ctx.translate(x, y);
      drawNovaGlyph(n.kind, s, P, p.spin * lt, a, p.seed);
      ctx.restore();
    }
    ctx.restore();
  }
}

// ---------- анимированные ауры (баф/щит/воскрешение) поверх юнита ----------
const auras = [];
function spawnAura(u, sheetName, dur = 1.0, hex = null) {
  if (!u) return;
  const sheet = hex ? getTintedAura(sheetName, hex) : VFX[sheetName];
  if (!sheet) return;
  auras.push({ u, sheet, t: 0, dur });
}
function updateAuras(dt) {
  for (const a of auras) a.t += dt;
  for (let i = auras.length - 1; i >= 0; i--) if (auras[i].t >= auras[i].dur) auras.splice(i, 1);
}
function drawAuras() {
  for (const a of auras) {
    const u = a.u; if (!u) continue;
    const k = a.t / a.dur;
    const dsc = depthScale(u.hy);
    const size = BODY_ON * 1.45 * dsc;   // компактнее (было 2.05 — накрывало всего героя)
    const alpha = k < 0.15 ? k / 0.15 : (k > 0.7 ? Math.max(0, 1 - (k - 0.7) / 0.3) : 1);
    // аура-лист (кольцо у земли + восходящий элемент) — кольцо садим ПРЯМО к ступням,
    // на землю: центр опускаем так, чтобы низ кадра лёг на линию ног (u.y).
    drawSheetFrame(a.sheet, u.x, u.y - size * 0.40, size, Math.min(0.999, k), 0, alpha, null);
  }
}

function spawnImpact(x, y, { big = false, crit = false, color = '#ffffff' } = {}) {
  const n = big ? 18 : 11;
  const sparks = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
    sparks.push({ a, len: (big ? 80 : 44) * FX_K * (0.6 + Math.random() * 0.7), sp: (big ? 560 : 380) * FX_K * (0.6 + Math.random() * 0.7) });
  }
  impacts.push({ x, y, t: 0, dur: big ? 0.62 : 0.46, color, crit, big, sparks });
}

function updateImpacts(dt) {
  for (const im of impacts) im.t += dt;
  for (let i = impacts.length - 1; i >= 0; i--) if (impacts[i].t >= impacts[i].dur) impacts.splice(i, 1);
}

function drawImpacts() {
  for (const im of impacts) {
    const k = im.t / im.dur, fade = 1 - k;
    ctx.save();
    ctx.translate(im.x, im.y);
    // расширяющееся кольцо
    ctx.globalAlpha = fade * 0.85; ctx.strokeStyle = im.color;
    ctx.lineWidth = (im.big ? 7 : 4) * fade * FX_K;
    ctx.beginPath(); ctx.arc(0, 0, (im.big ? 95 : 58) * FX_K * (0.2 + k), 0, Math.PI * 2); ctx.stroke();
    // яркое ядро
    ctx.globalAlpha = fade; ctx.fillStyle = im.crit ? '#fff' : im.color;
    ctx.beginPath(); ctx.arc(0, 0, (im.big ? 30 : 17) * FX_K * (1 - k * 0.7), 0, Math.PI * 2); ctx.fill();
    // искры-лучи
    ctx.strokeStyle = im.color; ctx.lineWidth = (im.big ? 4.5 : 3) * FX_K; ctx.lineCap = 'round';
    for (const s of im.sparks) {
      const d = s.sp * im.t;
      const x0 = Math.cos(s.a) * d, y0 = Math.sin(s.a) * d;
      const x1 = Math.cos(s.a) * (d + s.len * fade), y1 = Math.sin(s.a) * (d + s.len * fade);
      ctx.globalAlpha = fade;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
    ctx.restore();
  }
}
// ---------- взмах оружия при ближнем ударе (крест-дуга) ----------
const slashes = [];
// фирменная тема взмаха по герою
const SLASH_THEME = { helena: 'blood', sovereign: 'blood', ocean: 'water', reaper: 'moon', infernal: 'fire', malachar: 'necro', naga: 'water', blade: 'water', magma: 'fire' };
function spawnSlash(u, tgt, big) {
  const dsc = depthScale(tgt.hy);
  const y = tgt.y - BODY_ON * dsc * 0.55;
  const theme = SLASH_THEME[u.def.id] || null;
  const fire = theme === 'fire';
  const embers = [];
  if (fire) {
    const ne = big ? 16 : 11;
    for (let i = 0; i < ne; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, sp = (big ? 380 : 260) * (0.5 + Math.random());
      embers.push({ vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, size: 1.6 + Math.random() * 3, hot: Math.random() < 0.5 });
    }
  }
  const parts = [];
  if (theme === 'blood' || theme === 'water' || theme === 'moon' || theme === 'necro') {
    const np = big ? 20 : 13;
    for (let i = 0; i < np; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * (theme === 'moon' ? 1.2 : 2.4);
      const sp = (big ? 340 : 240) * (0.4 + Math.random());
      parts.push({ vx: Math.cos(a) * sp * u.face, vy: Math.sin(a) * sp - (theme === 'moon' ? 60 : 0), size: 1.4 + Math.random() * 3, tw: Math.random() * 6, seed: Math.random() });
    }
  }
  slashes.push({
    x: tgt.x, y, dir: u.face, t: 0, dur: big ? 0.34 : 0.26,
    color: HIT_COLOR[u.def.id] || '#fff', R: (big ? 104 : 70) * dsc, fire, embers, theme, parts,
  });
}
function updateSlashes(dt) {
  for (const s of slashes) s.t += dt;
  for (let i = slashes.length - 1; i >= 0; i--) if (slashes[i].t >= slashes[i].dur) slashes.splice(i, 1);
}
function drawSlashes() {
  for (const s of slashes) {
    const k = s.t / s.dur, fade = 1 - k;
    // огненная вспышка (Infernal) — спрайт фаербола + искры
    if (s.fire) {
      if (VFX.fireball) drawSheetFrame(VFX.fireball, s.x, s.y, s.R * 2.6, 0.15 + k * 0.55, 0, fade * 0.9, 'lighter');
      for (const e of s.embers) {
        const px = s.x + e.vx * s.t, py = s.y + e.vy * s.t + 620 * s.t * s.t;
        ctx.globalAlpha = fade; ctx.fillStyle = e.hot ? '#ffe6a0' : '#ff7a2a';
        ctx.beginPath(); ctx.arc(px, py, e.size * fade, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // тематические частицы (кровь/вода/луна/некроз)
    if (s.parts && s.parts.length) {
      for (const p of s.parts) {
        const grav = s.theme === 'moon' ? -40 : 780;   // луна — дым вверх, остальное падает
        const px = s.x + p.vx * s.t, py = s.y + p.vy * s.t + grav * s.t * s.t;
        const a = fade * (0.6 + 0.4 * Math.sin(s.t * 12 + p.tw));
        if (a <= 0) continue;
        if (s.theme === 'blood') { ctx.globalAlpha = a; ctx.fillStyle = p.seed < 0.4 ? '#ff5a6a' : '#a01522'; }
        else if (s.theme === 'water') { ctx.globalAlpha = a * 0.9; ctx.fillStyle = p.seed < 0.5 ? '#bfeaff' : '#4aa8e0'; }
        else if (s.theme === 'moon') { ctx.globalAlpha = a * 0.8; ctx.fillStyle = p.seed < 0.5 ? '#c9a0ff' : '#6a3fb0'; }
        else { ctx.globalAlpha = a * 0.85; ctx.fillStyle = p.seed < 0.5 ? '#c77bff' : '#3a2050'; }   // necro
        ctx.beginPath(); ctx.arc(px, py, p.size * (s.theme === 'moon' ? (0.6 + k) : fade), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // сама дуга-взмах
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.scale(s.dir, 1);
    // луна/некроз — второй встречный полумесяц (крест-накрест)
    if (s.theme === 'moon' || s.theme === 'necro') {
      ctx.save(); ctx.rotate(1.0 - k * 1.6); ctx.lineCap = 'round';
      ctx.globalAlpha = fade * 0.7; ctx.strokeStyle = s.color; ctx.lineWidth = 8 * fade;
      ctx.beginPath(); ctx.arc(0, 0, s.R * 0.9, -1.1, 0.55); ctx.stroke(); ctx.restore();
    }
    ctx.rotate(-1.0 + k * 1.9);       // проносится сверху вниз
    ctx.lineCap = 'round';
    ctx.globalAlpha = fade * 0.55; ctx.strokeStyle = s.color; ctx.lineWidth = 20 * fade;
    ctx.beginPath(); ctx.arc(0, 0, s.R, -1.15, 0.6); ctx.stroke();
    ctx.globalAlpha = fade * 0.85; ctx.strokeStyle = s.color; ctx.lineWidth = 10 * fade;
    ctx.beginPath(); ctx.arc(0, 0, s.R * 0.97, -1.1, 0.55); ctx.stroke();
    ctx.globalAlpha = fade; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4 * fade;
    ctx.beginPath(); ctx.arc(0, 0, s.R * 0.99, -1.05, 0.5); ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// ---------- гибель героя (вспышка + всплывающие души/пепел) ----------
const deaths = [];
function spawnDeath(u) {
  haptic('rigid');
  const dsc = depthScale(u.hy), parts = [];
  for (let i = 0; i < 26; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, sp = (55 + Math.random() * 150) * dsc;
    parts.push({
      x: (Math.random() * 2 - 1) * 40 * dsc, y: -Math.random() * BODY_ON * 0.9 * dsc,
      vx: Math.cos(a) * sp * 0.5, vy: Math.sin(a) * sp,
      size: 1.5 + Math.random() * 3.2, soul: Math.random() < 0.4, tw: Math.random() * 6,
    });
  }
  deaths.push({ x: u.x, y: u.y, dsc, side: u.side, t: 0, dur: 1.15, parts });
  SFX.death();
  // пассивка «Хранитель душ»: гибель союзника лечит живую команду
  const keeper = units.find((o) => o.side === u.side && o.hp > 0 && hasPassive(o, 'soulward'));
  if (keeper) for (const al of units) if (al.side === u.side && al.hp > 0) healUnit(al, Math.round(al.maxhp * 0.08));
}
function updateDeaths(dt) {
  for (const d of deaths) d.t += dt;
  for (let i = deaths.length - 1; i >= 0; i--) if (deaths[i].t >= deaths[i].dur) deaths.splice(i, 1);
}
function drawDeaths() {
  for (const d of deaths) {
    const k = d.t / d.dur, col = d.side === 'left' ? '150,235,180' : '240,150,150';
    // вспышка-кольцо в начале
    if (k < 0.35) {
      const kk = k / 0.35;
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = (1 - kk) * 0.85;
      ctx.strokeStyle = `rgba(${col},1)`; ctx.lineWidth = 5 * (1 - kk);
      ctx.beginPath(); ctx.ellipse(d.x, d.y - BODY_ON * d.dsc * 0.4, (30 + kk * 95) * d.dsc, (30 + kk * 95) * d.dsc * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    // тёмное пятно на земле
    ctx.globalAlpha = Math.max(0, 1 - k * 1.2) * 0.4; ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(d.x, d.y, 55 * d.dsc, 15 * d.dsc, 0, 0, Math.PI * 2); ctx.fill();
    // частицы-души/пепел (всплывают)
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const p of d.parts) {
      const px = d.x + p.x + p.vx * d.t, py = d.y + p.y + p.vy * d.t - 45 * d.t * d.dsc;
      const a = Math.max(0, 1 - k) * (0.5 + 0.5 * Math.sin(d.t * 8 + p.tw));
      ctx.globalAlpha = a; ctx.fillStyle = p.soul ? (d.side === 'left' ? '#c7ffd6' : '#ffd4d4') : '#9a8873';
      ctx.beginPath(); ctx.arc(px, py, p.size * (1 - k * 0.5), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }
}

// ---------- молния с неба (Storm Herald) ----------
const storms = [];
function spawnStorm(t) {
  const dsc = depthScale(t.hy);
  const x = t.x + (Math.random() * 2 - 1) * 10;
  const y1 = t.y - BODY_ON * dsc * 0.5, y0 = -20;
  const segs = []; const n = 10;
  for (let i = 0; i <= n; i++) { const f = i / n; segs.push({ x: x + (Math.random() * 2 - 1) * 22 * (1 - f * 0.3), y: y0 + (y1 - y0) * f }); }
  segs[n].x = x;
  const branches = [];
  for (let b = 0; b < 2; b++) {
    const s = segs[3 + Math.floor(Math.random() * 4)], bs = [{ x: s.x, y: s.y }];
    for (let k = 0; k < 3; k++) bs.push({ x: bs[k].x + (Math.random() * 2 - 1) * 30, y: bs[k].y + 18 + Math.random() * 14 });
    branches.push(bs);
  }
  storms.push({ x, y: y1, segs, branches, color: '#7ab8ff', t: 0, dur: 0.4 });
  spawnImpact(x, y1, { big: true, color: '#bfe6ff' });
  superFlash = Math.max(superFlash, 0.25); superFlashColor = '#bfe6ff';
  shake = Math.max(shake, 9);
  SFX.thunder();
}
function updateStorms(dt) { for (const s of storms) s.t += dt; for (let i = storms.length - 1; i >= 0; i--) if (storms[i].t >= storms[i].dur) storms.splice(i, 1); }
function drawStorms() {
  for (const s of storms) {
    const k = s.t / s.dur;
    const on = k < 0.6 ? (0.5 + 0.5 * Math.sin(s.t * 80)) : Math.max(0, 1 - (k - 0.6) / 0.4);
    if (on <= 0) continue;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const path = (pts, w, col, a) => { ctx.globalAlpha = a; ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke(); };
    path(s.segs, 9, s.color, on * 0.4);
    path(s.segs, 4, s.color, on * 0.7);
    path(s.segs, 1.6, '#ffffff', on);
    for (const b of s.branches) { path(b, 3, s.color, on * 0.5); path(b, 1.2, '#eaffff', on * 0.8); }
    ctx.restore(); ctx.globalAlpha = 1;
  }
}

// ---------- метеориты + лава (супер Chronarch) ----------
const meteors = [];
const lavas = [];
// метеоры по одному врагу; первый несёт урон (наносит при падении)
function spawnMeteors(tgtUnit, attacker, noDamage) {
  const x = tgtUnit.x, groundY = tgtUnit.y;
  const n = 2;
  for (let i = 0; i < n; i++) {
    const tx = x + (Math.random() * 2 - 1) * 45, ty = groundY - 4;
    const r = 15 * (0.85 + Math.random() * 0.5);
    const verts = []; const nv = 9;
    for (let j = 0; j < nv; j++) { const a = (j / nv) * Math.PI * 2; const rr = r * (0.66 + Math.random() * 0.5); verts.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
    meteors.push({
      sx: tx + (Math.random() * 2 - 1) * 55, sy: ty - 430 - Math.random() * 80, tx, ty,  // почти вертикально, с неба
      t: 0, delay: i * 0.14 + Math.random() * 0.1, dur: 0.44, r, hit: false,
      verts, rot: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 7,
      dmg: (i === 0 && !noDamage) ? { attacker, target: tgtUnit } : null,   // первый камень наносит урон
    });
  }
}
function spawnLava(x, y, r) { lavas.push({ x, y, r: r * 2.4, t: 0, dur: 2.8 }); }
function updateMeteors(dt) {
  for (let i = meteors.length - 1; i >= 0; i--) {
    const m = meteors[i]; m.t += dt; const lt = m.t - m.delay;
    if (lt >= m.dur && !m.hit) {
      m.hit = true;
      spawnImpact(m.tx, m.ty - 6, { big: true, color: '#ff7a2a' });
      spawnLava(m.tx, m.ty, m.r);
      shake = Math.max(shake, 8);
      if (m.dmg) { SFX.meteor(); applyHit(m.dmg.attacker, m.dmg.target, true, 2.0); }  // урон + звук при падении
    }
    if (lt >= m.dur + 0.06) meteors.splice(i, 1);
  }
}
function updateLavas(dt) { for (const l of lavas) l.t += dt; for (let i = lavas.length - 1; i >= 0; i--) if (lavas[i].t >= lavas[i].dur) lavas.splice(i, 1); }
function drawLavas() {
  const now = performance.now() / 1000;
  for (const l of lavas) {
    const k = l.t / l.dur, fade = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    ctx.save(); ctx.globalAlpha = fade;
    ctx.fillStyle = '#2a140a'; ctx.beginPath(); ctx.ellipse(l.x, l.y, l.r, l.r * 0.34, 0, 0, Math.PI * 2); ctx.fill();
    const g = ctx.createRadialGradient(l.x, l.y, 2, l.x, l.y, l.r);
    g.addColorStop(0, `rgba(255,225,130,${fade})`); g.addColorStop(0.5, `rgba(255,110,40,${fade * 0.9})`); g.addColorStop(1, 'rgba(120,30,10,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(l.x, l.y, l.r * 0.85, l.r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 4; i++) { const ph = (now * 1.5 + i * 0.31 + l.x * 0.01) % 1; const bx = l.x + Math.sin(i * 3 + l.x) * l.r * 0.5, by = l.y - ph * 9; ctx.globalAlpha = fade * (1 - ph) * 0.7; ctx.fillStyle = '#ffdc78'; ctx.beginPath(); ctx.arc(bx, by, 2 + ph * 2, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
// рисует один кадр спрайт-листа. frac 0..1 -> номер кадра. blend='lighter' для аддитивного свечения.
function drawSheetFrame(sheet, x, y, size, frac, rot, alpha, blend) {
  const img = sheet && (sheet.img || IMG[sheet.src]); if (!img) return false;
  const fr = Math.max(0, Math.min(sheet.frames - 1, Math.floor(frac * sheet.frames)));
  ctx.save();
  if (blend) ctx.globalCompositeOperation = blend;
  ctx.globalAlpha = alpha == null ? 1 : alpha;
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  // отступ 1px внутрь кадра: у листов эффектов (fireball/ice) содержимое подходит
  // к краю на 2px, и при увеличении в шар затягивало кусок соседнего кадра
  const r = frameDrawRect(sheet, img, fr, 1, -size / 2, -size / 2, size, size);
  ctx.drawImage(img, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]);
  ctx.restore();
  return true;
}

function drawMeteors() {
  const now = performance.now() / 1000;
  const sheet = VFX.fireball, simg = sheet && IMG[sheet.src];
  for (const m of meteors) {
    const lt = m.t - m.delay; if (lt < 0 || m.hit) continue;
    const k = Math.min(1, lt / m.dur);
    const x = m.sx + (m.tx - m.sx) * k, y = m.sy + (m.ty - m.sy) * k;
    const ang = Math.atan2(m.ty - m.sy, m.tx - m.sx), back = ang + Math.PI;
    // настоящий спрайт-фаербол: во время падения крутим кадры «шар+хвост» (2..12), хвост назад по траектории
    if (simg) {
      const frac = (2 + (k * 10)) / sheet.frames;   // кадры 2..12 — устойчивый летящий шар
      const size = m.r * 7.5;
      // голова фаербола смотрит вправо (0) -> поворачиваем по направлению полёта, хвост уходит назад
      drawSheetFrame(sheet, x, y, size, frac, ang + METEOR_ROT, 0.96, 'lighter');
      continue;
    }
    // 1) длинный огненный хвост (назад по траектории, сужается и мерцает)
    const tlen = 120 + m.r * 3;
    for (let s = 12; s >= 0; s--) {
      const f = s / 12;
      const flick = 1 + 0.18 * Math.sin(now * 40 + s + m.r);
      const px = x + Math.cos(back) * tlen * f + Math.cos(ang + Math.PI / 2) * Math.sin(s + now * 20) * 3;
      const py = y + Math.sin(back) * tlen * f;
      const rr = m.r * (1 - f * 0.85) * 1.15 * flick;
      ctx.globalAlpha = (1 - f) * 0.55;
      ctx.fillStyle = f < 0.25 ? '#fff2b0' : f < 0.55 ? '#ffc24a' : '#ff5a1e';
      ctx.beginPath(); ctx.arc(px, py, Math.max(0.5, rr), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 2) ореол жара
    const gl = ctx.createRadialGradient(x, y, 2, x, y, m.r * 2.2);
    gl.addColorStop(0, 'rgba(255,180,90,0.7)'); gl.addColorStop(1, 'rgba(255,90,30,0)');
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, m.r * 2.2, 0, Math.PI * 2); ctx.fill();
    // 3) камень — неровный вращающийся полигон
    ctx.save();
    ctx.translate(x, y); ctx.rotate(m.rot + m.spin * lt);
    // тело
    ctx.fillStyle = '#241811';
    ctx.beginPath(); m.verts.forEach((v, j) => j ? ctx.lineTo(v[0], v[1]) : ctx.moveTo(v[0], v[1])); ctx.closePath(); ctx.fill();
    // раскалённые трещины
    ctx.strokeStyle = '#ff7a2a'; ctx.lineWidth = 2; ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(-m.r * 0.5, -m.r * 0.2); ctx.lineTo(m.r * 0.1, m.r * 0.15); ctx.lineTo(m.r * 0.5, -m.r * 0.1);
    ctx.moveTo(-m.r * 0.1, -m.r * 0.5); ctx.lineTo(0, m.r * 0.1);
    ctx.stroke();
    // раскалённый передний край (по направлению полёта)
    ctx.globalAlpha = 0.8; ctx.rotate(-(m.rot + m.spin * lt));  // компенсируем вращение для края
    const eg = ctx.createRadialGradient(Math.cos(ang) * m.r * 0.5, Math.sin(ang) * m.r * 0.5, 1, 0, 0, m.r * 1.1);
    eg.addColorStop(0, 'rgba(255,220,120,0.9)'); eg.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(0, 0, m.r * 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// планировщик очереди: в каждый момент бьёт ровно один герой
let actor = null, turnGap = 0.5, orderList = [], orderPos = 0;

function buildOrder() {
  orderList = [...units].sort((a, b) => b.def.spd - a.def.spd); // по скорости
  orderPos = -1;
}

// ---------- система способностей (кит: 2 активки + ульта + пассивка) ----------
// poison/silence/blind добавлены вместе с их проходом в движок: без этого
// «очищение» их не снимало, резонанс не считал целью с дебаффом, и ауры
// дебаффа на них не появлялось — то есть три дебаффа были невидимы во всём.
const DEBUFFS = new Set(['burn', 'curse', 'slow', 'frozen', 'stun', 'bleed', 'wither', 'expose', 'poison', 'silence', 'blind', 'sleep', 'mark']);
// для диспела: сервер снимает ВСЕ положительные статусы (аудит 13.09 — уклонение,
// ускорение, шипы, вампиризм и провокация висели бейджами после снятия)
const BUFF_STATUSES = new Set(['buff', 'rage', 'shield', 'fortify', 'regen', 'immune', 'evasion', 'haste', 'thorns', 'vamp', 'taunt']);
function hasPassive(u, id) { return u.def.passive && u.def.passive.id === id; }
function abilityReady(u, a) {
  if (a.ult && round < 2) return false;   // супер-способности — не раньше 2-го раунда
  return (round - (u.cd[a.id] ?? -999)) >= a.cd;
}
function abilityUsable(u, a) {
  if (['all', 'one', 'lowest', 'two'].includes(a.target)) return enemiesOf(u).length > 0;
  if (a.revive && units.some((o) => o.side === u.side && o.hp <= 0 && o.deathFx)) return true;  // есть кого воскрешать
  if (a.heal) {   // лечение — только если кто-то ранен (не тратим впустую)
    return units.some((o) => o.side === u.side && o.hp > 0 && o.hp < o.maxhp * 0.92);
  }
  return true;    // щит/бафф/self — всегда доступно
}
// выбор хода: ульта (если готова) -> активка -> иначе базовая атака (null)
function chooseAbility(u) {
  const abs = u.def.abilities || [];
  const ready = abs.filter((a) => abilityReady(u, a) && abilityUsable(u, a));
  return ready.find((a) => a.ult) || ready.find((a) => !a.ult) || null;
}
function ultOf(u) { return (u.def.abilities || []).find((a) => a.ult); }
// разрешение целей способности
function resolveTargets(u, a) {
  const en = enemiesOf(u), allies = units.filter((o) => o.side === u.side && o.hp > 0);
  const t = a ? a.target : 'one';
  // провокация: одиночные цели переводятся на провоцирующего врага
  const taunters = en.filter((e) => e.status.some((s) => s.type === 'taunt'));
  const foe = taunters.length ? taunters : en;
  switch (t) {
    case 'all': return en;
    case 'lowest': return foe.length ? [foe.slice().sort((x, y) => x.hp - y.hp)[0]] : [];
    case 'two': return foe.slice().sort((x, y) => x.hp - y.hp).slice(0, 2);
    case 'self': return [u];
    case 'allyLow': return allies.length ? [allies.slice().sort((x, y) => (x.hp / x.maxhp) - (y.hp / y.maxhp))[0]] : [];
    case 'allyTwo': return allies.slice().sort((x, y) => (x.hp / x.maxhp) - (y.hp / y.maxhp)).slice(0, 2);
    case 'allyAll': return allies;
    default: {   // 'one' — round-robin, не фокусим одного (кроме провокации)
      if (!foe.length) return [];
      const ordered = foe.slice().sort((x, y) => (x.hy - y.hy) || (x.hx - y.hx));
      const i = atkRot[u.side] % ordered.length; atkRot[u.side]++;
      return [ordered[i]];
    }
  }
}

function advanceTurn() {
  for (let n = 0; n < orderList.length; n++) {
    orderPos++;
    if (orderPos >= orderList.length) { orderPos = 0; round++; tickStatuses(); }
    const u = orderList[orderPos];
    if (u.hp > 0 && enemiesOf(u).length) return u;
  }
  return null;
}

// ---------- состав команд (расстановка из раздела «Герои») ----------
const HERO = Object.fromEntries(ROSTER.map((h) => [h.id, h]));
const TEAM = {
  left: ['dawnguard', 'crusher', 'soulbinder'],
  right: ['ember', 'infernal', 'reaper'],
};
// ---------- прогрессия: уровни героев + ресурсы (localStorage) ----------
const RESOURCES = { gold: 0, gems: 0, wood: 0, stone: 0, iron: 0, summonCards: 0 };
let LEVELS = {};
let ENERGY = 30; const ENERGY_MAX = 30;
let GOLD = 0, GEMS = 0;

// ── Ежедневные квесты ──
const DAILY_QUEST_DEFS = [
  { id: 'battles3', icon: '⚔️', title: 'Complete 3 battles', metric: 'battles', target: 3, reward: { gold: 800, gems: 10 } },
  { id: 'summon1', icon: '✨', title: 'Summon a hero', metric: 'summons', target: 1, reward: { gold: 500, gems: 8 } },
  { id: 'levelup2', icon: '📈', title: 'Level up heroes 2 times', metric: 'heroLevelUps', target: 2, reward: { gold: 500, gems: 10 } },
  { id: 'collect1', icon: '⛏', title: 'Collect resources', metric: 'resourceCollects', target: 1, reward: { gold: 400, wood: 300 } },
  { id: 'wins2', icon: '🏆', title: 'Win 2 battles', metric: 'wins', target: 2, reward: { gold: 600, gems: 5 } },
];
let dailyQuests = { date: '', progress: {}, claimed: [] };

function todayKey() { return new Date().toISOString().slice(0, 10); }
function ensureDailyQuests() {
  const today = todayKey();
  if (dailyQuests.date !== today) dailyQuests = { date: today, progress: {}, claimed: [] };
}
function questProgress(metric, amount) {
  ensureDailyQuests();
  dailyQuests.progress[metric] = (dailyQuests.progress[metric] || 0) + (amount || 1);
  saveProgress();
}
function claimQuest(id) {
  ensureDailyQuests();
  if (dailyQuests.claimed.includes(id)) return;
  const def = DAILY_QUEST_DEFS.find((d) => d.id === id);
  if (!def) return;
  const prog = dailyQuests.progress[def.metric] || 0;
  if (prog < def.target) return;
  dailyQuests.claimed.push(id);
  if (def.reward.gold) RESOURCES.gold += def.reward.gold;
  if (def.reward.gems) RESOURCES.gems += def.reward.gems;
  if (def.reward.wood) RESOURCES.wood += def.reward.wood;
  syncGoldGems();
  saveProgress();
  updateTopbar();
}
function dailyDoneCount() {
  ensureDailyQuests();
  return DAILY_QUEST_DEFS.filter((d) => dailyQuests.claimed.includes(d.id)).length;
}

// ── Серия входов ──
const LOGIN_REWARDS = [
  { day: 1, gold: 2000, icon: '🪙' },
  { day: 2, gold: 3000, wood: 2000, icon: '🪵' },
  { day: 3, gold: 4000, stone: 2000, gems: 1, icon: '💎' },
  { day: 4, gold: 5000, wood: 3000, stone: 2000, icon: '🪨' },
  { day: 5, gold: 6000, gems: 2, icon: '💎' },
  { day: 6, gold: 8000, wood: 4000, stone: 3000, gems: 2, icon: '🎁' },
  { day: 7, gold: 12000, wood: 6000, stone: 5000, gems: 6, summonCards: 2, icon: '👑' },
];
let loginStreak = { lastDay: '', streak: 0, claimedToday: false };

function checkLoginStreak() {
  const today = todayKey();
  if (loginStreak.lastDay === today) return;
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (loginStreak.lastDay === yesterday) {
    loginStreak.streak++;
  } else {
    loginStreak.streak = 1;
  }
  loginStreak.lastDay = today;
  loginStreak.claimedToday = false;
  saveProgress();
}
function claimLoginReward() {
  if (loginStreak.claimedToday) return;
  const dayIdx = ((loginStreak.streak - 1) % 7);
  const reward = LOGIN_REWARDS[dayIdx];
  if (!reward) return;
  const mult = 1 + Math.min(1, Math.max(0, loginStreak.streak - 7) * 0.04);
  if (reward.gold) RESOURCES.gold += Math.round(reward.gold * mult);
  if (reward.wood) RESOURCES.wood += Math.round(reward.wood * mult);
  if (reward.stone) RESOURCES.stone += Math.round(reward.stone * mult);
  if (reward.gems) RESOURCES.gems += reward.gems;
  if (reward.summonCards) RESOURCES.summonCards += reward.summonCards;
  loginStreak.claimedToday = true;
  syncGoldGems();
  saveProgress();
  updateTopbar();
  renderLoginStrip();
}

// ── Пассивный доход ──
const PASSIVE_INCOME = { gold: 300, wood: 300, stone: 300, iron: 300 };
let lastIncomeTs = Date.now();
function collectPassiveIncome() {
  const now = Date.now();
  const elapsed = Math.min((now - lastIncomeTs) / 1000, 12 * 3600);
  if (elapsed < 60) return 0;
  const hours = elapsed / 3600;
  let total = 0;
  for (const [res, perHour] of Object.entries(PASSIVE_INCOME)) {
    const gained = Math.floor(perHour * hours);
    if (gained > 0) { RESOURCES[res] += gained; total += gained; }
  }
  lastIncomeTs = now;
  questProgress('resourceCollects', 1);
  syncGoldGems();
  saveProgress();
  updateTopbar();
  return total;
}

function syncGoldGems() { GOLD = RESOURCES.gold; GEMS = RESOURCES.gems; }
function syncResFromGold() { RESOURCES.gold = GOLD; RESOURCES.gems = GEMS; }

function loadProgress() {
  try {
    const raw = localStorage.getItem('ba_progress');
    if (raw) {
      const d = JSON.parse(raw);
      if (d.resources) Object.assign(RESOURCES, d.resources);
      LEVELS = d.levels || {};
      BUILDING_LEVELS = d.buildingLevels || {};
      ENERGY = d.energy ?? ENERGY_MAX;
      dailyQuests = d.dailyQuests || { date: '', progress: {}, claimed: [] };
      loginStreak = d.loginStreak || { lastDay: '', streak: 0, claimedToday: false };
      lastIncomeTs = d.lastIncomeTs || Date.now();
    } else {
      let raw2 = null; try { raw2 = localStorage.getItem('ba_gold'); } catch(_) {}
      RESOURCES.gold = raw2 == null ? 400 : (parseInt(raw2, 10) || 0);
      try { LEVELS = JSON.parse(localStorage.getItem('ba_levels') || '{}') || {}; } catch(_) { LEVELS = {}; }
      let gm = null; try { gm = localStorage.getItem('ba_gems'); } catch(_) {}
      RESOURCES.gems = gm == null ? 500 : (parseInt(gm, 10) || 0);
      RESOURCES.wood = 200;
      RESOURCES.stone = 100;
      RESOURCES.iron = 50;
      RESOURCES.summonCards = 1;
    }
  } catch(_) { RESOURCES.gold = 400; RESOURCES.gems = 500; RESOURCES.wood = 200; RESOURCES.stone = 100; RESOURCES.iron = 50; }
  syncGoldGems();
  ENERGY = ENERGY_MAX;
}
function saveProgress() {
  try {
    syncResFromGold();
    localStorage.setItem('ba_progress', JSON.stringify({
      resources: RESOURCES, levels: LEVELS, buildingLevels: BUILDING_LEVELS, energy: ENERGY,
      dailyQuests, loginStreak, lastIncomeTs,
    }));
  } catch(_) {}
  apiSave();
}
function heroLevel(id) { return LEVELS[id] || 1; }
function heroStatMult(id) { return 1 + (heroLevel(id) - 1) * 0.08; }
function lvlCost(level) { return 60 + (level - 1) * 40; }
const MAX_LVL = 10;
function levelUpHero(id) {
  const lvl = heroLevel(id);
  if (lvl >= MAX_LVL) return;
  const cost = lvlCost(lvl);
  if (GOLD < cost) { flashGold(); return; }
  GOLD -= cost; LEVELS[id] = lvl + 1;
  questProgress('heroLevelUps', 1);
  saveProgress(); updateGold(); renderHeroes();
}
function awardGold(n) { GOLD += n; syncResFromGold(); saveProgress(); updateGold(); }
function updateGold() { const el = document.getElementById('curGold'); if (el) el.textContent = fmtNum(GOLD); }
function flashGold() { const el = document.getElementById('curGold'); if (el) { el.style.color = '#ff6a6a'; setTimeout(() => el.style.color = '', 450); } }
function fmtNum(n) { return n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n); }

// ── персональные боевые статы по классу ──
// crit — шанс крита, critDmg — множитель крита, def — % снижения получаемого урона,
// eva — уклонение, acc — точность (гасит eva цели), dbl — скорость атаки = шанс доп. удара.
const CLASS_CS = {
  tank:     { crit: .12, critDmg: 1.6, def: .22, eva: .04, acc: .05, dbl: .00 },
  dps:      { crit: .30, critDmg: 1.9, def: .06, eva: .08, acc: .10, dbl: .10 },
  aoe:      { crit: .20, critDmg: 1.7, def: .08, eva: .06, acc: .08, dbl: .03 },
  control:  { crit: .18, critDmg: 1.7, def: .08, eva: .11, acc: .08, dbl: .04 },
  healer:   { crit: .12, critDmg: 1.6, def: .10, eva: .08, acc: .05, dbl: .00 },
  support:  { crit: .15, critDmg: 1.7, def: .09, eva: .09, acc: .06, dbl: .02 },
  assassin: { crit: .18, critDmg: 2.1, def: .04, eva: .16, acc: .12, dbl: .16 },
};
function combatStatsFor(h, lvl) {
  let ks = HERO_CLASS[h.id]; ks = Array.isArray(ks) ? ks : [ks];
  let base = { crit: 0, critDmg: 0, def: 0, eva: 0, acc: 0, dbl: 0 }; let n = 0;
  for (const k of ks) { const p = CLASS_CS[k]; if (p) { for (const s in base) base[s] += p[s]; n++; } }
  if (n) { for (const s in base) base[s] /= n; }
  else base = { crit: .20, critDmg: 1.7, def: .06, eva: .10, acc: .06, dbl: .04 };
  // рост боевых статов по уровню (умеренный, до 10 ур)
  const g = Math.max(0, (lvl || 1) - 1);
  base.crit += g * 0.004; base.critDmg += g * 0.012; base.def += g * 0.004;
  base.eva += g * 0.002; base.acc += g * 0.003; base.dbl += g * 0.003;
  return base;
}
// тип урона: магия (от ИНТ) vs физический (от СИЛЫ)
const MAG_VFX = new Set(['proj', 'shards', 'storm', 'meteors', 'watervortex', 'nuke']);
const PHYS_VFX = new Set(['melee', 'wave', 'holy', 'firewhirl', 'quake']);
// доля магического урона в ките (0 = чистый боец, 1 = чистый маг) — определяет ГЛАВНЫЙ стат
function magAffFor(h) {
  const dmg = (h.abilities || []).filter((a) => a.mult > 0);
  if (!dmg.length) return h.role === 'caster' ? 1 : 0;
  const mag = dmg.filter((a) => MAG_VFX.has(a.vfx)).length;
  return mag / dmg.length;
}

function makeUnit(h, side, pos, slot = 0) {
  const m = heroStatMult(h.id);
  const hp = Math.round(h.hp * m), atk = Math.round(h.atk * m);
  return {
    def: h, side, slot, role: h.role, cs: combatStatsFor(h, heroLevel(h.id)), magAff: magAffFor(h),
    hx: pos.x, hy: pos.y, x: pos.x, y: pos.y,
    hp, maxhp: hp, atk,
    face: side === 'left' ? 1 : -1,
    st: 'idle', t: 0, dur: 0,
    anim: null, frame: 0, hitDone: false, isSuper: false,
    ability: null, targets: [], cd: {},
    status: [], target: null, flash: 0, hurt: 0, alpha: 1,
    ragePts: 0, rageCost: 0,   // ярость из серверного лога и цена ульты (карточки HUD)
  };
}
function buildUnits() {
  units = [];
  for (const side of ['left', 'right']) {
    const pos = side === 'left' ? LEFT_POS : RIGHT_POS;
    TEAM[side].forEach((id, i) => {
      const h = HERO[id];
      if (h && pos[i]) units.push(makeUnit(h, side, pos[i], i));
    });
  }
  buildOrder();
  actor = null; turnGap = 0.6;
}

function enemiesOf(u) { return units.filter((o) => o.side !== u.side && o.hp > 0); }
function alive(side) { return units.filter((u) => u.side === side && u.hp > 0); }

// ---------- боевая логика ----------
// счётчики распределения обычных атак по каждой стороне (round-robin)
const atkRot = { left: 0, right: 0 };

function sheetOf(u, kind) {
  const s = u.def.sheets[kind];
  if (s && IMG[s.src]) return s;
  // fallback: атака -> любой имеющийся лист, супер -> attack
  if (kind === 'super' && u.def.sheets.attack && IMG[u.def.sheets.attack.src]) return u.def.sheets.attack;
  return null;
}

function startAttack(u, a) {
  const tgts = (REPLAY.on && u._rEvents)
    ? [...new Set(u._rEvents.map((ev) => REPLAY.idMap[ev.targetId]).filter(Boolean))]
    : resolveTargets(u, a);
  const support = !!(a && a.mult === 0);       // лечение/щит/бафф/self — без урона
  if (!support && tgts.length === 0) return;   // нет целей для урона — пропуск
  const isSuper = !!(a && a.ult);
  u.ability = a; u.targets = tgts; u.target = tgts[0] || null;
  u.isSuper = isSuper; u.hitDone = false; u.frame = 0;
  // В реплее полная кинематика — только на ПЕРВУЮ ульту героя за бой: в
  // затяжном бою каждая ульта с затемнением, наездом и слоу-мо превращала
  // показ в слайд-шоу. Дальше — лишь короткий баннер с именем навыка.
  const fullCine = isSuper && (!REPLAY.on || !REPLAY.ultSeen.has(u));
  if (isSuper && REPLAY.on) REPLAY.ultSeen.add(u);
  const ultText = (REPLAY.on && u._rSkillKeyed) || (a && a.name) || 'SUPER SKILL';
  if (isSuper && !fullCine) {
    banner = { text: ultText, color: HIT_COLOR[u.def.id] || '#ffd24a', t: 0, dur: 0.9 };
  }
  if (fullCine) {   // баннер названия навыка + вспышка + кинематографичная камера
    banner = { text: ultText, color: HIT_COLOR[u.def.id] || '#ffd24a', t: 0, dur: 1.7 };
    superFlash = 0.55; superFlashColor = HIT_COLOR[u.def.id] || '#ffffff';
    // кадрируем по кастеру и целям (работает и в вертикальном поле, где сцена
    // втрое выше кадра), затем не выпускаем камеру за края карты
    const fx = support ? u.x : (u.targets.length ? u.targets.reduce((s, e) => s + e.x, 0) / u.targets.length : W / 2);
    const fy = support ? u.y : (u.targets.length ? u.targets.reduce((s, e) => s + e.y, 0) / u.targets.length : u.y);
    camTarget.x = (u.x + fx) / 2;
    camTarget.y = (u.y + fy) / 2 - BODY_ON * 0.45;
    camTarget.zoom = 1.22;
    clampCamTarget();
    // Кинематика идёт в реальном времени (updateCinematic), а бой — со
    // скоростью игрока: на ×3 наезд 1.35 с растягивался на три хода. Делим.
    cineT = 0; cineDur = 1.35 / Math.max(1, speed);
    SFX.superCast();
  }
  const kind = (a && a.anim) ? a.anim : 'attack';
  u.anim = sheetOf(u, kind);
  // движение: ближник с ударным навыком подбегает; каст/поддержка — на месте
  const meleeStrike = u.role === 'melee' && !support && (!a || a.vfx === 'melee' || a.vfx === 'wave' || a.vfx === 'holy' || a.vfx === 'firewhirl');
  if (meleeStrike) {
    u.approached = true;   // подходил бить → потом вернётся на место
    u.st = 'approach'; u.t = 0; u.dur = 0.32;
  } else {
    // Каст/бафф/дальник бьёт С МЕСТА. Жёстко ставим на домашнюю точку, иначе
    // герой, не докативший 'return' с прошлого удара, «пятится назад» уже во
    // время каста баффа — и это читается как отступление.
    u.approached = false;
    u.x = u.hx; u.y = u.hy; u.ox = 0;
    u.st = 'attack'; u.t = 0;
    u.dur = u.anim ? (u.anim.frames / u.anim.fps) : 0.5;
    if (!support) {   // заряд заклинания у рук — до момента выброса
      let hitT = u.anim ? ((u.anim.hit ?? Math.floor(u.anim.frames * 0.5)) / u.anim.fps) : u.dur * 0.5;
      const vfx = u.ability && u.ability.vfx;
      if (u.anim && (vfx === 'proj' || vfx === 'shards' || vfx === 'storm' || vfx === 'meteors')) {
        hitT = Math.min(hitT, (u.anim.frames * 0.28) / u.anim.fps);
      }
      spawnCharge(u, hitT);
    }
  }
}

// нанесение урона (мили — сразу в момент удара; маги — по прилёту снаряда)
function applyHit(u, tgt, isSuper, mult0, noCounter, ability) {
  if (!tgt || tgt.hp <= 0) return;
  const topY = tgt.y - BODY_ON * 0.95;
  // уклонение = eva цели минус acc атакующего (супер всегда попадает)
  const effEva = Math.max(0.02, Math.min(0.50, (tgt.cs ? tgt.cs.eva : 0.10) - (u.cs ? u.cs.acc : 0)));
  if (!isSuper && !mult0 && Math.random() < effEva) {
    floaters.push({ x: tgt.x, y: topY, vy: -55, life: 1, dodge: true });
    SFX.dodge();
    return;
  }
  let mult = mult0 || (isSuper ? 2.6 : 1);
  // тип урона: магический бьёт от ИНТ, физический — от СИЛЫ. Свой тип — полный, чужой слабее.
  if (u.magAff != null) {
    const isMag = ability ? MAG_VFX.has(ability.vfx) : (u.role === 'caster');
    const onType = isMag ? (u.magAff >= 0.5) : (u.magAff < 0.5);
    if (!onType) mult *= 0.85;
  }
  if (hasStatus(u, 'rage')) mult *= 1.4;   // ярость усиливает
  if (hasStatus(u, 'buff')) mult *= 1.35;  // бафф атаки
  if (hasStatus(u, 'slow')) mult *= 0.7;   // замедление ослабляет
  // пассивки атакующего (усиление урона)
  if (hasPassive(u, 'execute') && tgt.hp < tgt.maxhp * 0.5) mult *= 1.2;        // добивание слабых
  if (hasPassive(u, 'berserk') && u.hp < u.maxhp * 0.5) mult *= 1.25;           // берсерк на низком HP
  if (hasPassive(u, 'resonance') && tgt.status.some((s) => DEBUFFS.has(s.type))) mult *= 1.3;  // по целям с дебаффом
  if (hasPassive(u, 'static') && tgt.status.some((s) => s.type === 'stun' || s.type === 'slow')) mult *= 1.3;  // статический заряд
  if (hasPassive(u, 'undertow') && tgt.status.some((s) => s.type === 'slow' || s.type === 'frozen')) mult *= 1.25;  // подводное течение
  // АУРА АТАКИ: пока жив союзник со «знаменем» — вся команда бьёт сильнее
  if (units.some((o) => o.side === u.side && o.hp > 0 && hasPassive(o, 'warbanner'))) mult *= 1.12;
  if (hasPassive(u, 'stormreap') && tgt.status.some((s) => s.type === 'stun' || s.type === 'slow')) mult *= 1.25;  // жнец бури
  if (hasPassive(u, 'frostaura') && tgt.status.some((s) => s.type === 'slow' || s.type === 'frozen')) mult *= 1.25;  // морозная аура
  if (hasPassive(u, 'lichlord') && tgt.status.some((s) => s.type === 'curse' || s.type === 'wither')) mult *= 1.25;  // власть лича
  if (hasPassive(u, 'plaguemark') && tgt.status.some((s) => s.type === 'wither' || s.type === 'curse')) mult *= 1.25;  // чумная метка
  if (hasPassive(u, 'miasma') && tgt.status.some((s) => s.type === 'curse' || s.type === 'poison')) mult *= 1.06;
  if (hasPassive(u, 'demonwrath') && u.hp < u.maxhp * 0.5) mult *= 1.15;
  if (hasPassive(u, 'temporal') && tgt.status.some((s) => s.type === 'slow' || s.type === 'stun')) mult *= 1.10;
  if (hasPassive(u, 'predator') && tgt.status.some((s) => s.type === 'bleed' || s.type === 'burn')) mult *= 1.20;
  if (hasPassive(u, 'luminance') && u.hp > u.maxhp * 0.7) mult *= 1.12;
  if (hasPassive(u, 'deathmark') && tgt.hp < tgt.maxhp * 0.3) mult *= 1.25;
  if (units.some((o) => o.side === u.side && o.hp > 0 && hasPassive(o, 'warcry'))) mult *= 1.08;
  // блок — гасит часть урона (обычные атаки)
  let block = false;
  if (!isSuper && !mult0 && Math.random() < 0.15) { mult *= 0.4; block = true; }
  const critChance = (u.cs ? u.cs.crit : 0.25) + (hasPassive(u, 'assassin') ? 0.2 : 0) + (hasPassive(u, 'venomfang') ? 0.15 : 0) + (hasPassive(u, 'shadowstep') ? 0.12 : 0);
  const crit = !block && Math.random() < critChance;
  let dmg = Math.round(u.atk * mult * (0.85 + Math.random() * 0.3) * (crit ? (u.cs ? u.cs.critDmg : 1.7) : 1));
  if (ability && ability.execute && tgt.hp <= tgt.maxhp * ability.execute) dmg = Math.round(dmg * 2.4);  // казнь ослабленной цели
  const exp = tgt.status.find((s) => s.type === 'expose');                       // уязвимость — цель получает больше урона
  if (exp && exp.amt > 0) dmg = Math.round(dmg * (1 + exp.amt));
  const preMit = dmg;                                                            // база до снижений (для предохранителя)
  if (tgt.cs && tgt.cs.def > 0) dmg = Math.round(dmg * (1 - tgt.cs.def));        // ЗАЩИТА цели
  if (hasPassive(tgt, 'bonearmor')) dmg = Math.round(dmg * 0.85);               // пассивка защиты
  if (hasPassive(tgt, 'guardian')) dmg = Math.round(dmg * 0.85);                 // Страж — −20% урона
  if (hasPassive(tgt, 'sandarmor')) dmg = Math.round(dmg * 0.92);
  if (hasPassive(tgt, 'frostguard')) dmg = Math.round(dmg * 0.90);
  if (hasPassive(tgt, 'ironshell')) dmg = Math.round(dmg * 0.90);
  const fort = tgt.status.find((s) => s.type === 'fortify');                     // укрепление — % снижения урона
  if (fort && fort.amt > 0) dmg = Math.round(dmg * (1 - fort.amt));
  // Заступник Зари: пока паладин жив, вся его команда получает меньше урона
  if (units.some((o) => o.side === tgt.side && o.hp > 0 && hasPassive(o, 'dawnward'))) dmg = Math.round(dmg * 0.92);
  // АУРА ЗАЩИТЫ: пока жив союзник с «эгидой» — вся команда получает меньше урона
  if (units.some((o) => o.side === tgt.side && o.hp > 0 && hasPassive(o, 'aegisward'))) dmg = Math.round(dmg * 0.90);
  if (dmg > 0) dmg = Math.max(dmg, Math.round(preMit * 0.12));                    // предохранитель: минимум 12% урона проходит
  // щит поглощает урон
  const sh = tgt.status.find((s) => s.type === 'shield');
  if (sh && sh.amt > 0 && dmg > 0) {
    const absorbed = Math.min(dmg, sh.amt);
    dmg -= absorbed; sh.amt -= absorbed;
    floaters.push({ x: tgt.x + 22, y: topY - 20, vy: -48, life: 1, shield: true, dmg: absorbed });
    tgt.shieldFlash = 1;   // барьер вспыхивает при поглощении
    if (sh.amt <= 0) tgt.status = tgt.status.filter((s) => s !== sh);
    SFX.block();
  }
  tgt.hp = Math.max(0, tgt.hp - dmg);
  tgt.hurt = 0.25; tgt.flash = 0.18;
  floaters.push({ x: tgt.x + (Math.random() * 2 - 1) * 16, y: topY, vy: -60, life: 1, dmg, crit, super: isSuper, block });
  spawnImpact(tgt.x, tgt.y - BODY_ON * depthScale(tgt.hy) * 0.5,
    { big: isSuper, crit, color: HIT_COLOR[u.def.id] || '#ffffff' });
  shake = Math.max(shake, isSuper ? 14 : (crit ? 6 : 3));
  // вес удара: отлёт цели от атакующего + рывок атакующего + микро-стоп кадра
  const away = (tgt.x >= u.x ? 1 : -1);
  tgt.ox = (tgt.ox || 0) + away * (isSuper ? 30 : crit ? 17 : 9);
  if (u.role === 'melee') u.ox = (u.ox || 0) + u.face * (isSuper ? 12 : 7);
  if (isSuper) hitStop = Math.max(hitStop, 0.09);
  else if (crit) hitStop = Math.max(hitStop, 0.05);
  if (block) SFX.block();
  else if (u.role === 'melee') SFX.hit(crit || isSuper);   // звук ближнего удара
  // пассивки при нанесении урона
  if (hasPassive(u, 'lifesteal') && dmg > 0) healUnit(u, Math.round(dmg * 0.15));         // вампиризм
  if (hasPassive(u, 'aegisgen') && dmg > 0 && u.hp > 0) addShield(u, Math.round(dmg * 0.10), 2);  // Клинок и щит — атака даёт щит
  if (hasPassive(u, 'bloodpact') && dmg > 0) { const al = lowestAlly(u); if (al) healUnit(al, Math.round(dmg * 0.3)); }  // командный вампиризм
  if (hasPassive(u, 'soulreap') && dmg > 0) healUnit(u, Math.round(dmg * 0.05));
  if (hasPassive(u, 'chill') && tgt.hp > 0 && Math.random() < 0.25) addStatus(tgt, 'slow', 2);  // мерзлота
  // Терновая броня: защитник отражает часть урона обратно атакующему
  if (hasPassive(tgt, 'thorns') && dmg > 0 && u !== tgt && u.hp > 0) {
    const refl = Math.round(dmg * 0.18);
    if (refl > 0) {
      u.hp = Math.max(0, u.hp - refl); u.hurt = 0.2; u.flash = 0.15;
      floaters.push({ x: u.x + (Math.random() * 2 - 1) * 14, y: u.y - BODY_ON * 0.9, vy: -55, life: 1, dmg: refl, thorns: true });
      spawnImpact(u.x, u.y - BODY_ON * depthScale(u.hy) * 0.5, { color: '#7fd08a' });
    }
  }
  // статусы способности (горение/проклятие/оглушение/ярость …)
  if (ability && ability.onHit) {
    for (const e of ability.onHit) {
      if (e.chance != null && Math.random() > e.chance) continue;
      const dst = e.self ? u : tgt;
      if (dst.hp > 0) {
        addStatus(dst, e.st, e.n, e.amt);
        if (e.st === 'expose' && !e.self) spawnAura(dst, 'fx_debuffaura', 0.7, '#c060ff');   // пробитие брони — фиолетовая дебаф-аура
      }
    }
  }
  // диспел — снять баффы (щит/укрепление/ярость/атака/реген/иммунитет) с врага
  if (ability && ability.dispel && tgt.hp > 0) {
    const before = tgt.status.length;
    tgt.status = tgt.status.filter((s) => !BUFF_STATUSES.has(s.type));
    if (tgt.status.length < before) {
      floaters.push({ x: tgt.x, y: topY - 30, vy: -46, life: 1, dispel: true });
      spawnAura(tgt, 'fx_debuffaura', 0.7, '#ff5aa0');
    }
  }
  // скорость атаки: шанс доп. удара при базовой атаке (ослабленный, без повторов)
  if (!ability && !mult0 && !isSuper && tgt.hp > 0 && u.hp > 0 && u.cs && Math.random() < u.cs.dbl) {
    floaters.push({ x: tgt.x - 18, y: topY - 14, vy: -48, life: 1, dbl: true });
    applyHit(u, tgt, false, 0.6, true, null);
  }
  // контратака: ближник отвечает на обычный ближний удар (без цепочки)
  if (!isSuper && !noCounter && !block && tgt.hp > 0 &&
      tgt.role === 'melee' && u.role === 'melee' && u.hp > 0 && Math.random() < 0.18) {
    floaters.push({ x: tgt.x, y: topY - 26, vy: -50, life: 1, counter: true });
    spawnSlash(tgt, u, false);
    applyHit(tgt, u, false, 0.6, true);    // ослабленный ответ, без повторной контры
  }
}

// момент удара — разыгрываем способность по её данным (или базовую атаку)

// Косметика способности БЕЗ урона. Нужна в реплее: там HP и статусы берутся из
// серверного лога, а раньше блок эффектов вообще не выполнялся — у мага горел
// заряд в руке, и он ничего не бросал. Возвращает вид эффекта, чтобы вызывающий
// знал, надо ли отложить урон до прилёта снаряда.
function spawnAbilityFx(u, tgts, isUlt, a) {
  const vfx = a ? a.vfx : (u.role === 'melee' ? 'melee' : 'proj');
  const color = HIT_COLOR[u.def.id] || '#fff';
  // ПОДДЕРЖКА (лечение/щит/бафф, mult === 0). Обычный бой разбирает её в
  // releaseHit, но реплей выходит из функции раньше — и лечение с баффами
  // сваливалось сюда в default, то есть лекарь «рубил» союзника мечом вместо
  // зелёного круга. Здесь только косметика: HP, щиты и статусы в реплее
  // ставит серверный лог через applyReplayEvent.
  if (a && a.mult === 0) {
    const buffSt = (a.onHit || []).map((e) => e.st);
    const dur = isUlt ? 1.1 : 0.9;
    if (a.revive) {
      const dead = units.filter((o) => o.side === u.side && o.hp <= 0);
      if (dead.length) {
        spawnAura(dead[0], 'fx_revive', isUlt ? 1.15 : 0.95);
        superFlash = Math.max(superFlash, 0.55); superFlashColor = '#a9ffc9';
      }
    }
    for (const t of tgts) {
      if (t.hp <= 0) continue;
      if (a.heal) { spawnAura(t, 'fx_heal', dur); spawnHealFx(t); }
      else if (a.shield) spawnAura(t, 'fx_buffaura', dur, shieldHexOf(u));
      else if (buffSt.includes('buff') || buffSt.includes('rage')) spawnAura(t, 'fx_strength', dur);
      else if (buffSt.includes('fortify')) spawnAura(t, 'fx_mana', dur);
      else spawnAura(t, 'fx_buffaura', dur, color === '#fff' ? '#ffd24a' : color);
    }
    SFX.heal();
    return 'support';
  }
  switch (vfx) {
    case 'meteors':
      for (const e of enemiesOf(u)) spawnMeteors(e, u, true);
      shake = Math.max(shake, 12); break;
    case 'wave':
      spawnSlashWave(u, tgts); shake = Math.max(shake, 16); break;
    case 'holy':
      spawnHolyWave(u, tgts, isUlt); shake = Math.max(shake, isUlt ? 16 : 10); break;
    case 'firewhirl': {
      if (tgts.length) {
        const xs = tgts.map((t) => t.x), ys = tgts.map((t) => t.y);
        spawnFireWhirl((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2 - BODY_ON * 0.45, isUlt);
      }
      spawnFireWhirl(u.x, u.y - BODY_ON * 0.45, false);
      shake = Math.max(shake, isUlt ? 18 : 11); break;
    }
    case 'watervortex': {
      if (tgts.length) {
        const xs = tgts.map((t) => t.x), ys = tgts.map((t) => t.y);
        spawnWaterVortex((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2 - BODY_ON * 0.45, isUlt);
      }
      for (const t of tgts) spawnWaterVortex(t.x, t.y - BODY_ON * 0.45, false);
      shake = Math.max(shake, isUlt ? 18 : 11); break;
    }
    case 'quake':                                 // тектонический раскол — камни + лава по всем
      for (const e of enemiesOf(u)) spawnMeteors(e, u, true);
      for (const t of tgts) spawnShards(t.x, t.y, '#b08a5a', isUlt);
      shake = Math.max(shake, isUlt ? 22 : 14); break;
    case 'nuke':                                  // чумная вспышка — гроза + споры по всем
      for (const t of tgts) { spawnStorm(t); spawnShards(t.x, t.y, '#8fd66a', isUlt); }
      shake = Math.max(shake, isUlt ? 20 : 13); break;
    case 'shards':
      for (const t of tgts) spawnShards(t.x, t.y, color, isUlt); break;
    case 'storm':
      for (const t of tgts) spawnStorm(t);
      shake = Math.max(shake, isUlt ? 14 : 9); break;
    case 'proj':
      if (SUPER_THEME[u.def.id] === 'lightning') {
        // молния с неба (см. releaseHit): урон применяем сразу, не ждём прилёта —
        // поэтому возвращаем 'storm', и вызывающий не откладывает урон.
        for (const t of tgts) spawnStorm(t);
        shake = Math.max(shake, isUlt ? 14 : 9);
        return 'storm';
      }
      break;   // снаряды пускает вызывающий — с переносом урона на момент прилёта
    default:
      for (const t of tgts) spawnSlash(u, t, isUlt); break;
  }
  return vfx;
}

function releaseHit(u) {
  // РЕПЛЕЙ: применяем урон/HP/статусы строго по серверному логу
  if (REPLAY.on && u._rEvents) {
    const evs = u._rEvents; u._rEvents = null;
    // ульта/супер: показать сигнатурный супер-эффект/ауры, как в обычном бою
    const a0 = u.ability;
    const rtgts = [...new Set(evs.map((ev) => REPLAY.idMap[ev.targetId]).filter(Boolean))];
    if (a0 && a0.ult) { try { spawnSuperNova(u, rtgts); } catch (_) {} }
    const vfx = spawnAbilityFx(u, rtgts, !!(a0 && a0.ult), a0);
    if (vfx === 'proj' && rtgts.length) {
      // урон и цифры — по прилёту шара, иначе цель дёргается раньше выстрела
      const byTgt = new Map();
      for (const ev of evs) {
        const t = REPLAY.idMap[ev.targetId];
        if (!t) continue;
        if (!byTgt.has(t)) byTgt.set(t, []);
        byTgt.get(t).push(ev);
      }
      for (const [t, list] of byTgt) spawnProjectile(u, t, !!(a0 && a0.ult), a0 ? (a0.mult ?? 1) : 1, a0, list);
    } else {
      for (const ev of evs) { const tgt = REPLAY.idMap[ev.targetId]; if (tgt) applyReplayEvent(u, tgt, ev); }
    }
    return;
  }
  const a = u.ability;
  const isUlt = !!(a && a.ult);
  const mult = a ? (a.mult ?? 1) : 1;
  const color = HIT_COLOR[u.def.id] || '#fff';
  let tgts = (u.targets && u.targets.length) ? u.targets.filter((t) => t.hp > 0) : (u.target && u.target.hp > 0 ? [u.target] : []);

  if (isUlt) spawnSuperNova(u, tgts);   // сигнатурный супер-эффект героя (косметика поверх урона)

  // ── чистая поддержка (лечение / щит / бафф / воскрешение) ──
  if (a && a.mult === 0) {
    if (a.revive) {   // воскресить одного павшего союзника
      const dead = units.filter((o) => o.side === u.side && o.hp <= 0);
      if (dead.length) { reviveUnit(dead[0], a.revive); spawnAura(dead[0], 'fx_revive', a.ult ? 1.15 : 0.95); superFlash = Math.max(superFlash, 0.55); superFlashColor = '#a9ffc9'; }
    }
    for (const t of tgts) {
      if (t.hp <= 0) continue;
      if (a.cleanse) t.status = t.status.filter((s) => !DEBUFFS.has(s.type));   // очищение — снять дебаффы
      if (a.heal) healUnit(t, Math.round(t.maxhp * a.heal));
      if (a.shield) addShield(t, Math.round(t.maxhp * a.shield), 3);
      // РАЗНАЯ аура по типу способности (craftpix magic-buff pack):
      //  лечение → Life Recovery, щит → Immunity(в цвет барьера), атак-бафф → Strength, укреп → Mana
      const buffSt = (a.onHit || []).map((e) => e.st);
      const dur = a.ult ? 1.1 : 0.9;
      if (a.heal) { spawnAura(t, 'fx_heal', dur); spawnHealFx(t); }
      else if (a.shield) spawnAura(t, 'fx_buffaura', dur, shieldHexOf(u));
      else if (buffSt.includes('buff') || buffSt.includes('rage')) spawnAura(t, 'fx_strength', dur);
      else if (buffSt.includes('fortify')) spawnAura(t, 'fx_mana', dur);
      else spawnAura(t, 'fx_buffaura', dur, HIT_COLOR[u.def.id] || '#ffd24a');
      if (a.onHit) for (const e of a.onHit) {
        const dst = e.self ? u : t; if (dst.hp > 0) addStatus(dst, e.st, e.n, e.amt);
      }
    }
    SFX.heal();
    return;
  }

  // ── урон ──
  const vfx = a ? a.vfx : (u.role === 'melee' ? 'melee' : 'proj');
  switch (vfx) {
    case 'meteors':
      for (const e of enemiesOf(u)) spawnMeteors(e, u);   // урон при падении камня
      shake = Math.max(shake, 12);
      break;
    case 'wave':
      spawnSlashWave(u, tgts);
      for (const t of tgts) applyHit(u, t, isUlt, mult, false, a);
      shake = Math.max(shake, 16);
      break;
    case 'holy':
      spawnHolyWave(u, tgts, isUlt);
      for (const t of tgts) applyHit(u, t, isUlt, mult, false, a);
      shake = Math.max(shake, isUlt ? 16 : 10);
      break;
    case 'firewhirl': {
      const xs = tgts.map((t) => t.x), ys = tgts.map((t) => t.y);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2 - BODY_ON * 0.45;
      spawnFireWhirl(cx, cy, isUlt);
      spawnFireWhirl(u.x, u.y - BODY_ON * 0.45, false);   // вихрь и вокруг неё
      for (const t of tgts) applyHit(u, t, isUlt, mult, false, a);
      shake = Math.max(shake, isUlt ? 18 : 11);
      break;
    }
    case 'watervortex': {
      const xs = tgts.map((t) => t.x), ys = tgts.map((t) => t.y);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2 - BODY_ON * 0.45;
      spawnWaterVortex(cx, cy, isUlt);
      for (const t of tgts) { spawnWaterVortex(t.x, t.y - BODY_ON * 0.45, false); applyHit(u, t, isUlt, mult, false, a); }
      shake = Math.max(shake, isUlt ? 18 : 11);
      break;
    }
    case 'quake':                                 // тектонический раскол — камни + лава по всем
      for (const e of enemiesOf(u)) spawnMeteors(e, u, true);
      for (const t of tgts) { spawnShards(t.x, t.y, '#b08a5a', isUlt); applyHit(u, t, isUlt, mult, false, a); }
      shake = Math.max(shake, isUlt ? 22 : 14);
      break;
    case 'nuke':                                  // чумная вспышка — гроза + споры по всем
      for (const t of tgts) { spawnStorm(t); spawnShards(t.x, t.y, '#8fd66a', isUlt); applyHit(u, t, isUlt, mult, false, a); }
      shake = Math.max(shake, isUlt ? 20 : 13);
      break;
    case 'shards':
      for (const t of tgts) { spawnShards(t.x, t.y, color, isUlt); applyHit(u, t, isUlt, mult, false, a); }
      break;
    case 'storm':
      for (const t of tgts) { spawnStorm(t); applyHit(u, t, isUlt, mult, false, a); }
      shake = Math.max(shake, isUlt ? 14 : 9);
      break;
    case 'proj':
      if (SUPER_THEME[u.def.id] === 'lightning') {
        // Zephyros и другие storm/tempest-герои: молния бьёт СВЕРХУ по каждой
        // цели (гроза с неба), а не летит горизонтальным «шаром».
        for (const t of tgts) { spawnStorm(t); applyHit(u, t, isUlt, mult, false, a); }
        shake = Math.max(shake, isUlt ? 16 : 10);
      } else {
        for (const t of tgts) spawnProjectile(u, t, isUlt, mult, a);
      }
      break;
    default:   // 'melee'
      for (const t of tgts) { spawnSlash(u, t, isUlt); applyHit(u, t, isUlt, mult, false, a); }
      break;
  }
}

// ---------- волна-слэш от меча (AoE-супер Ocean) ----------
const waves = [];
const WAVE_THEME = { ocean: 'water', infernal: 'fire', sovereign: 'blood', warlord: 'quake', crusher: 'rune', naga: 'water', blade: 'water', magma: 'fire', stoneshell: 'quake', grimhorn: 'quake', frostclaw: 'water', pharaoh: 'quake', duskblade: 'blood', shadowpaw: 'blood', voidreaper: 'blood' };
function spawnSlashWave(u, ens) {
  if (!ens || !ens.length) return;
  const xs = ens.map((e) => e.x), ys = ens.map((e) => e.y);
  const y = (Math.min(...ys) + Math.max(...ys)) / 2 - BODY_ON * 0.45;
  const x0 = Math.min(...xs) - 70, x1 = Math.max(...xs) + 70;
  const theme = WAVE_THEME[u.def.id] || null;
  const parts = [];
  if (theme) {
    const np = 26;
    for (let i = 0; i < np; i++) parts.push({ fx: Math.random(), off: (Math.random() * 2 - 1) * 20, vy: -(60 + Math.random() * 160), size: 1.6 + Math.random() * 3, delay: Math.random() * 0.25, tw: Math.random() * 6, seed: Math.random() });
  }
  waves.push({ x0, x1, y, t: 0, dur: 0.55, color: HIT_COLOR[u.def.id] || '#6fe3d2', theme, parts });
}
function updateWaves(dt) {
  for (const w of waves) w.t += dt;
  for (let i = waves.length - 1; i >= 0; i--) if (waves[i].t >= waves[i].dur) waves.splice(i, 1);
}
function drawWaves() {
  for (const w of waves) {
    const k = w.t / w.dur, fade = 1 - k;
    const sweep = w.x0 + (w.x1 - w.x0) * Math.min(1, k * 1.5);
    const cy = w.y, ctrlY = cy - 90;
    ctx.save(); ctx.lineCap = 'round';
    // ореол
    ctx.globalAlpha = fade * 0.5; ctx.strokeStyle = w.color; ctx.lineWidth = 22 * fade;
    ctx.beginPath(); ctx.moveTo(w.x0, cy + 45); ctx.quadraticCurveTo((w.x0 + sweep) / 2, ctrlY, sweep, cy - 5); ctx.stroke();
    // основная дуга
    ctx.globalAlpha = fade * 0.95; ctx.lineWidth = 10 * fade;
    ctx.beginPath(); ctx.moveTo(w.x0, cy + 45); ctx.quadraticCurveTo((w.x0 + sweep) / 2, ctrlY, sweep, cy - 5); ctx.stroke();
    // яркий белый край
    ctx.globalAlpha = fade; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4 * fade;
    ctx.beginPath(); ctx.moveTo(w.x0, cy + 45); ctx.quadraticCurveTo((w.x0 + sweep) / 2, ctrlY, sweep, cy - 5); ctx.stroke();
    // трещина земли (землетрясение/руны) вдоль основания фронта
    if (w.theme === 'quake' || w.theme === 'rune') {
      const gy = cy + 46;
      ctx.globalAlpha = fade * 0.9;
      ctx.strokeStyle = w.theme === 'rune' ? '#8fd0ff' : '#3a2a18'; ctx.lineWidth = 3.5 * fade;
      ctx.beginPath(); ctx.moveTo(w.x0, gy);
      const seg = 9; let cxp = w.x0;
      for (let i = 1; i <= seg; i++) { cxp = w.x0 + (sweep - w.x0) * (i / seg); ctx.lineTo(cxp, gy + (i % 2 ? 7 : -6) * fade); }
      ctx.stroke();
      if (w.theme === 'rune') {   // светящееся ядро трещины
        ctx.globalAlpha = fade * 0.7; ctx.strokeStyle = '#e6f6ff'; ctx.lineWidth = 1.5 * fade; ctx.stroke();
      }
    }
    // тематические частицы вдоль фронта волны
    if (w.parts && w.parts.length) {
      ctx.globalCompositeOperation = (w.theme === 'fire' || w.theme === 'rune') ? 'lighter' : 'source-over';
      for (const p of w.parts) {
        const lt = Math.max(0, w.t - p.delay); if (lt <= 0) continue;
        const px = w.x0 + (sweep - w.x0) * p.fx + p.off;
        const py = cy + 20 + p.vy * lt + 700 * lt * lt;
        const a = fade * (0.55 + 0.45 * Math.sin(lt * 12 + p.tw));
        if (a <= 0) continue;
        ctx.globalAlpha = a;
        const sz = p.size * fade;
        if (w.theme === 'water') { ctx.fillStyle = p.seed < 0.5 ? '#cfeeff' : '#4aa8e0'; ctx.beginPath(); ctx.arc(px, py, sz, 0, Math.PI * 2); ctx.fill(); }
        else if (w.theme === 'fire') { ctx.fillStyle = p.seed < 0.5 ? '#ffdd88' : '#ff6a2a'; ctx.beginPath(); ctx.arc(px, py, sz, 0, Math.PI * 2); ctx.fill(); }
        else if (w.theme === 'quake') { ctx.fillStyle = p.seed < 0.5 ? '#6b563c' : '#4a3a26'; ctx.save(); ctx.translate(px, py); ctx.rotate(lt * 6 + p.tw); ctx.fillRect(-sz, -sz, sz * 2, sz * 2); ctx.restore(); }
        else if (w.theme === 'rune') { ctx.fillStyle = p.seed < 0.5 ? '#bfe6ff' : '#5aa0e0'; ctx.save(); ctx.translate(px, py); ctx.rotate(lt * 8 + p.tw); ctx.beginPath(); ctx.moveTo(0, -sz * 1.4); ctx.lineTo(sz, sz); ctx.lineTo(-sz, sz); ctx.closePath(); ctx.fill(); ctx.restore(); }
        else { ctx.fillStyle = p.seed < 0.4 ? '#ff5a6a' : '#a01522'; ctx.beginPath(); ctx.arc(px, py, sz, 0, Math.PI * 2); ctx.fill(); }   // blood
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
  }
}

// ---------- СВЯТОЙ ЗОЛОТОЙ ЭФФЕКТ (полумесяц зари) — паладин ----------
const holy = [];
function spawnHolyWave(u, ens, big) {
  if (!ens || !ens.length) return;
  const xs = ens.map((e) => e.x), ys = ens.map((e) => e.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2 - BODY_ON * 0.45;
  const span = (Math.max(...xs) - Math.min(...xs)) / 2 + (big ? 150 : 110);
  const rays = [];
  const nr = big ? 16 : 11;
  for (let i = 0; i < nr; i++) rays.push({ a: (i / nr) * Math.PI * 2 + Math.random() * 0.2, len: (big ? 130 : 95) * (0.7 + Math.random() * 0.6), delay: Math.random() * 0.12 });
  const motes = [];
  const nm = big ? 26 : 16;
  for (let i = 0; i < nm; i++) motes.push({ ang: Math.random() * Math.PI * 2, r0: 10 + Math.random() * 40, sp: 60 + Math.random() * 150, size: 1.6 + Math.random() * 3.2, delay: Math.random() * 0.25, tw: Math.random() * 6 });
  holy.push({ cx, cy, span, face: u.face, big, t: 0, dur: big ? 0.8 : 0.62, rays, motes });
  SFX.superCast ? null : null;
}
function updateHoly(dt) {
  for (const h of holy) h.t += dt;
  for (let i = holy.length - 1; i >= 0; i--) if (holy[i].t >= holy[i].dur) holy.splice(i, 1);
}
function drawHoly() {
  const G = '255,214,90', WARM = '255,180,60';
  for (const h of holy) {
    const k = h.t / h.dur, fade = 1 - k, env = Math.sin(Math.min(1, k) * Math.PI);
    const cx = h.cx, cy = h.cy;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 1) вспышка-ядро (солнце)
    const flashA = env * (h.big ? 0.9 : 0.7);
    if (flashA > 0) {
      const R = (h.big ? 120 : 85) * (0.5 + k * 0.8);
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, R);
      g.addColorStop(0, `rgba(255,248,220,${flashA})`);
      g.addColorStop(0.4, `rgba(${G},${flashA * 0.7})`);
      g.addColorStop(1, `rgba(${WARM},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    }
    // 2) солнечные лучи
    for (const r of h.rays) {
      const lt = Math.max(0, h.t - r.delay); if (lt <= 0) continue;
      const a = Math.max(0, 1 - k) * 0.8;
      const len = r.len * Math.min(1, (lt / h.dur) * 1.8);
      ctx.globalAlpha = a; ctx.strokeStyle = `rgba(${G},${a})`; ctx.lineWidth = (h.big ? 3.5 : 2.5);
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(r.a) * 12, cy + Math.sin(r.a) * 12);
      ctx.lineTo(cx + Math.cos(r.a) * len, cy + Math.sin(r.a) * len); ctx.stroke();
    }
    // 3) большой золотой полумесяц (взмах глефы)
    ctx.lineCap = 'round';
    const sweep = h.span * Math.min(1, k * 1.6);
    const dir = h.face || 1;
    const x0 = cx - dir * h.span, x1 = cx - dir * (h.span - sweep * 2);
    const topY = cy - (h.big ? 120 : 90);
    const drawArc = (col, w, al) => {
      ctx.globalAlpha = al; ctx.strokeStyle = col; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(x0, cy + 40); ctx.quadraticCurveTo((x0 + x1) / 2, topY, x1, cy - 5); ctx.stroke();
    };
    drawArc(`rgba(${WARM},1)`, (h.big ? 26 : 20) * fade, fade * 0.5);   // ореол
    drawArc(`rgba(${G},1)`, (h.big ? 12 : 9) * fade, fade * 0.95);       // основная золотая дуга
    drawArc('rgba(255,250,230,1)', (h.big ? 5 : 3.5) * fade, fade);      // яркий край
    // 4) восходящие золотые искры
    for (const m of h.motes) {
      const lt = Math.max(0, h.t - m.delay); if (lt <= 0) continue;
      const rise = m.sp * lt;
      const px = cx + Math.cos(m.ang) * m.r0 + Math.sin(lt * 4 + m.tw) * 12;
      const py = cy - rise;
      const a = Math.max(0, 1 - lt / (h.dur * 1.1)) * (0.6 + 0.4 * Math.sin(lt * 9 + m.tw));
      if (a <= 0) continue;
      ctx.globalAlpha = a; ctx.fillStyle = `rgb(${G})`;
      ctx.beginPath(); ctx.arc(px, py, m.size, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = a * 0.6; ctx.fillStyle = '#fff8dc';
      ctx.beginPath(); ctx.arc(px, py, m.size * 0.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// ---------- ОГНЕННЫЙ ВИХРЬ (супер Emberscale Duelist) ----------
const firewhirls = [];
function spawnFireWhirl(cx, cy, big) {
  const arcs = [];
  const na = big ? 5 : 4;
  for (let i = 0; i < na; i++) arcs.push({ r: (big ? 55 : 42) + i * (big ? 26 : 20), off: Math.random() * 6.28, sp: 7 + Math.random() * 4, ccw: i % 2 === 0 });
  const embers = [];
  const ne = big ? 34 : 22;
  for (let i = 0; i < ne; i++) embers.push({ ang: Math.random() * 6.28, r0: 20 + Math.random() * (big ? 130 : 90), sp: 70 + Math.random() * 160, size: 1.6 + Math.random() * 3.4, delay: Math.random() * 0.3, tw: Math.random() * 6, spin: (Math.random() < 0.5 ? 1 : -1) * (2 + Math.random() * 3) });
  firewhirls.push({ cx, cy, big, t: 0, dur: big ? 0.85 : 0.65, arcs, embers, R: big ? 175 : 125 });
  SFX.meteor && SFX.meteor();
}
function updateFireWhirls(dt) {
  for (const f of firewhirls) f.t += dt;
  for (let i = firewhirls.length - 1; i >= 0; i--) if (firewhirls[i].t >= firewhirls[i].dur) firewhirls.splice(i, 1);
}
function drawFireWhirl() {
  for (const f of firewhirls) {
    const k = f.t / f.dur, env = Math.sin(Math.min(1, k) * Math.PI), cx = f.cx, cy = f.cy;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 1) раскалённое ядро
    const coreA = env * (f.big ? 0.95 : 0.8);
    if (coreA > 0) {
      const R = f.R * (0.35 + k * 0.7);
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, R);
      g.addColorStop(0, `rgba(255,245,200,${coreA})`);
      g.addColorStop(0.35, `rgba(255,150,40,${coreA * 0.8})`);
      g.addColorStop(0.7, `rgba(220,60,20,${coreA * 0.4})`);
      g.addColorStop(1, 'rgba(180,30,10,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    }
    // 2) вращающиеся огненные дуги-языки
    const grow = Math.min(1, k * 1.5);
    for (const a of f.arcs) {
      const rot = a.off + f.t * a.sp * (a.ccw ? -1 : 1);
      const r = a.r * grow;
      const fade = Math.max(0, 1 - k) * 0.9;
      for (let s = 0; s < 2; s++) {   // два слоя: широкий тёмный + яркий
        ctx.globalAlpha = fade * (s ? 0.95 : 0.5);
        ctx.strokeStyle = s ? 'rgba(255,170,60,1)' : 'rgba(210,60,20,1)';
        ctx.lineWidth = (s ? 5 : 12) * (f.big ? 1.2 : 1) * fade;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(cx, cy, r, rot, rot + Math.PI * 1.15); ctx.stroke();
      }
      // яркая голова языка
      ctx.globalAlpha = fade; ctx.fillStyle = '#fff3d0';
      const hx2 = cx + Math.cos(rot + Math.PI * 1.15) * r, hy2 = cy + Math.sin(rot + Math.PI * 1.15) * r;
      ctx.beginPath(); ctx.arc(hx2, hy2, (f.big ? 5 : 3.5) * fade, 0, Math.PI * 2); ctx.fill();
    }
    // 3) искры-угли по спирали вверх-наружу
    for (const e of f.embers) {
      const lt = Math.max(0, f.t - e.delay); if (lt <= 0) continue;
      const ang = e.ang + lt * e.spin;
      const rad = (e.r0 + e.sp * lt) * grow;
      const px = cx + Math.cos(ang) * rad, py = cy + Math.sin(ang) * rad - e.sp * lt * 0.5;
      const a = Math.max(0, 1 - lt / (f.dur * 1.05)) * (0.6 + 0.4 * Math.sin(lt * 10 + e.tw));
      if (a <= 0) continue;
      ctx.globalAlpha = a; ctx.fillStyle = lt < 0.2 ? '#ffd27a' : '#ff6a2a';
      ctx.beginPath(); ctx.arc(px, py, e.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// ---------- водный смерч / мальстрём (супер Наги) ----------
const watervortices = [];
function spawnWaterVortex(cx, cy, big) {
  const arcs = [];
  const na = big ? 6 : 4;
  for (let i = 0; i < na; i++) arcs.push({ r: (big ? 52 : 40) + i * (big ? 24 : 18), off: Math.random() * 6.28, sp: 6 + Math.random() * 3.5, ccw: false });
  const drops = [];
  const nd = big ? 40 : 26;
  for (let i = 0; i < nd; i++) drops.push({ ang: Math.random() * 6.28, r0: 16 + Math.random() * (big ? 140 : 95), sp: 60 + Math.random() * 150, size: 1.6 + Math.random() * 3.2, delay: Math.random() * 0.3, tw: Math.random() * 6, spin: (2.4 + Math.random() * 3) });
  watervortices.push({ cx, cy, big, t: 0, dur: big ? 0.9 : 0.68, arcs, drops, R: big ? 185 : 130 });
  SFX.meteor && SFX.meteor();
}
function updateWaterVortices(dt) {
  for (const f of watervortices) f.t += dt;
  for (let i = watervortices.length - 1; i >= 0; i--) if (watervortices[i].t >= watervortices[i].dur) watervortices.splice(i, 1);
}
function drawWaterVortex() {
  for (const f of watervortices) {
    const k = f.t / f.dur, env = Math.sin(Math.min(1, k) * Math.PI), cx = f.cx, cy = f.cy;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 1) водяное ядро-столб
    const coreA = env * (f.big ? 0.9 : 0.75);
    if (coreA > 0) {
      const R = f.R * (0.35 + k * 0.7);
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, R);
      g.addColorStop(0, `rgba(220,250,255,${coreA})`);
      g.addColorStop(0.35, `rgba(90,200,235,${coreA * 0.8})`);
      g.addColorStop(0.7, `rgba(40,120,200,${coreA * 0.4})`);
      g.addColorStop(1, 'rgba(20,70,150,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    }
    // 2) вращающиеся водяные спирали
    const grow = Math.min(1, k * 1.5);
    for (const a of f.arcs) {
      const rot = a.off + f.t * a.sp * (a.ccw ? -1 : 1);
      const r = a.r * grow;
      const fade = Math.max(0, 1 - k) * 0.9;
      for (let s = 0; s < 2; s++) {
        ctx.globalAlpha = fade * (s ? 0.95 : 0.5);
        ctx.strokeStyle = s ? 'rgba(150,225,255,1)' : 'rgba(40,120,200,1)';
        ctx.lineWidth = (s ? 5 : 12) * (f.big ? 1.2 : 1) * fade;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(cx, cy, r, rot, rot + Math.PI * 1.15); ctx.stroke();
      }
      ctx.globalAlpha = fade; ctx.fillStyle = '#eaffff';
      const hx2 = cx + Math.cos(rot + Math.PI * 1.15) * r, hy2 = cy + Math.sin(rot + Math.PI * 1.15) * r;
      ctx.beginPath(); ctx.arc(hx2, hy2, (f.big ? 5 : 3.5) * fade, 0, Math.PI * 2); ctx.fill();
    }
    // 3) брызги по спирали вверх-наружу
    for (const e of f.drops) {
      const lt = Math.max(0, f.t - e.delay); if (lt <= 0) continue;
      const ang = e.ang + lt * e.spin;
      const rad = (e.r0 + e.sp * lt) * grow;
      const px = cx + Math.cos(ang) * rad, py = cy + Math.sin(ang) * rad - e.sp * lt * 0.5;
      const a = Math.max(0, 1 - lt / (f.dur * 1.05)) * (0.6 + 0.4 * Math.sin(lt * 10 + e.tw));
      if (a <= 0) continue;
      ctx.globalAlpha = a; ctx.fillStyle = lt < 0.2 ? '#d6f7ff' : '#4aa8e0';
      ctx.beginPath(); ctx.arc(px, py, e.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// ---------- осколки/копья из-под врага (супер магов) ----------
const shards = [];
function hx(hex) { hex = hex.replace('#', ''); if (hex.length === 3) hex = hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2]; return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]; }
function hexA(hex, a) { const [r, g, b] = hx(hex); return `rgba(${r},${g},${b},${a})`; }
function shade(hex, amt) { let [r, g, b] = hx(hex); return `rgb(${Math.max(0, Math.min(255, r + amt)) | 0},${Math.max(0, Math.min(255, g + amt)) | 0},${Math.max(0, Math.min(255, b + amt)) | 0})`; }
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const easeOut = (k) => 1 - Math.pow(1 - k, 3);

function spawnShards(x, groundY, color, big) {
  const n = big ? 11 : 8, crystals = [];
  const spread = big ? 34 : 26;               // компактно, прямо под врагом
  for (let i = 0; i < n; i++) {
    crystals.push({
      dx: (Math.random() * 2 - 1) * spread,
      h: (big ? 75 : 54) * (0.4 + Math.random() * 0.8),   // копья ниже вдвое
      w: (big ? 30 : 24) * (0.6 + Math.random() * 0.6),
      tilt: (Math.random() - 0.5) * 0.6,
      delay: Math.random() * 0.12,
    });
  }
  crystals.sort((a, b) => a.h - b.h);          // низкие сзади, высокие спереди
  const parts = [], np = big ? 24 : 15;
  for (let i = 0; i < np; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6, sp = (big ? 480 : 340) * (0.4 + Math.random() * 0.9);
    parts.push({ vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, size: 1.5 + Math.random() * 3, white: Math.random() < 0.6 });
  }
  // рваные края ледяного пятна на земле
  const edge = [], ne = 14;
  for (let i = 0; i < ne; i++) edge.push(0.75 + Math.random() * 0.35);
  shards.push({ x, y: groundY, color, big, t: 0, dur: big ? 0.9 : 0.75, crystals, parts, spread, edge });
  SFX.ice();
}
function updateShards(dt) {
  for (const s of shards) s.t += dt;
  for (let i = shards.length - 1; i >= 0; i--) if (shards[i].t >= shards[i].dur) shards.splice(i, 1);
}
function drawShards() {
  for (const s of shards) {
    const k = s.t / s.dur;
    ctx.save();
    ctx.translate(s.x, s.y + 6);
    // 1) ледяное пятно на земле (рваный полигон + свечение)
    const patchA = Math.max(0, 1 - k * 1.05);
    if (patchA > 0) {
      const R = s.spread * 2.1, grow = Math.min(1, k / 0.25);
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, R);
      g.addColorStop(0, hexA('#ffffff', patchA * 0.55));
      g.addColorStop(0.5, hexA(s.color, patchA * 0.42));
      g.addColorStop(1, hexA(s.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      s.edge.forEach((rf, i) => {
        const a = (i / s.edge.length) * Math.PI * 2, rr = R * rf * grow;
        const px = Math.cos(a) * rr, py = Math.sin(a) * rr * 0.34;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      });
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = patchA * 0.7; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // 2) осколки-частицы (за кристаллами)
    for (const p of s.parts) {
      const px = p.vx * s.t, py = p.vy * s.t + 340 * s.t * s.t;
      const a = Math.max(0, 1 - k * 1.15);
      if (a <= 0 || py > 4) continue;
      ctx.globalAlpha = a; ctx.fillStyle = p.white ? '#ffffff' : s.color;
      ctx.beginPath(); ctx.arc(px, py - 2, p.size * (1 - k * 0.4), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 3) плотные огранённые кристаллы
    for (const c of s.crystals) {
      const lt = clamp01((s.t - c.delay) / (s.dur - c.delay));
      if (lt <= 0) continue;
      const grow = easeOut(Math.min(1, lt / 0.28));
      const fade = lt < 0.7 ? 1 : 1 - (lt - 0.7) / 0.3;
      const h = c.h * grow, w = c.w * grow;
      ctx.save();
      ctx.translate(c.dx, 0); ctx.rotate(c.tilt);
      ctx.globalAlpha = fade * 0.96;
      const g = ctx.createLinearGradient(0, 0, 0, -h);
      g.addColorStop(0, shade(s.color, -60)); g.addColorStop(0.5, s.color); g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-w / 2, 0); ctx.lineTo(-w * 0.34, -h * 0.5); ctx.lineTo(0, -h);
      ctx.lineTo(w * 0.34, -h * 0.5); ctx.lineTo(w / 2, 0); ctx.closePath(); ctx.fill();
      // рёбра
      ctx.globalAlpha = fade * 0.9; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -h); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath(); ctx.moveTo(-w * 0.14, 0); ctx.lineTo(-w * 0.05, -h * 0.55); ctx.lineTo(0, -h); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = fade * 0.4; ctx.fillStyle = shade(s.color, -75);
      ctx.beginPath(); ctx.moveTo(w * 0.06, 0); ctx.lineTo(w * 0.06, -h * 0.5); ctx.lineTo(0, -h); ctx.lineTo(w / 2, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // 4) настоящий спрайт ледяного взрыва поверх кристаллов (аддитивно)
    if (VFX.ice) {
      const size = s.spread * (s.big ? 4.4 : 3.6);
      const a = Math.max(0, Math.sin(k * Math.PI)) * 0.95;
      drawSheetFrame(VFX.ice, 0, -size * 0.34, size, k, 0, a, 'lighter');
    }
    ctx.restore();
  }
}

function spawnProjectile(u, tgt, isSuper, mult, ability, replayEvents) {
  const ds = depthScale(u.y), dt2 = depthScale(tgt.y);
  const sx = u.x + u.face * 42 * FX_K, sy = u.y - BODY_ON * ds * 0.62;
  const ex = tgt.x, ey = tgt.y - BODY_ON * dt2 * 0.5;
  const dist = Math.hypot(ex - sx, ey - sy);
  // Вид снаряда по стихии героя: лёд/кровь по id, иначе arcane.
  // (Молния у storm/tempest-героев бьёт с неба — см. spawnStorm в releaseHit,
  //  сюда такие снаряды уже не доходят.)
  const type = u.def.id === 'frostmourne' ? 'ice'
    : u.def.id === 'sovereign' ? 'blood'
    : 'arcane';
  const color = HIT_COLOR[u.def.id] || '#fff';
  spawnImpact(sx, sy, { color });   // вспышка выброса у руки
  SFX.cast();
  projectiles.push({
    attacker: u, target: tgt, isSuper, mult: mult ?? (isSuper ? 2.6 : 1), ability, type, color, big: isSuper, replayEvents,
    sx, sy, ex, ey, t: 0, dur: Math.max(0.42, Math.min(0.75, dist / 900)), trail: [],
    spin: Math.random() * 6.28,
    orbs: [0, 1, 2].map((i) => ({ ph: (i / 3) * 6.28, r: (9 + Math.random() * 6) * FX_K })),
  });
}

function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i]; p.t += dt;
    const k = Math.min(1, p.t / p.dur);
    p.x = p.sx + (p.ex - p.sx) * k;
    p.y = p.sy + (p.ey - p.sy) * k - Math.sin(k * Math.PI) * 26; // лёгкая дуга
    p.trail.push({ x: p.x, y: p.y, a: 1 });
    if (p.trail.length > 12) p.trail.shift();
    for (const t of p.trail) t.a -= dt * 3.5;
    if (k >= 1) {
      if (p.type === 'ice') SFX.ice(); else SFX.arcaneHit();   // импакт по стихии
      if (p.replayEvents) for (const ev of p.replayEvents) applyReplayEvent(p.attacker, p.target, ev);   // урон из серверного лога — по прилёту
      else applyHit(p.attacker, p.target, p.isSuper, p.mult, false, p.ability);
      projectiles.splice(i, 1);
    }
  }
}

function drawProjectiles() {
  for (const p of projectiles) {
    const n = p.trail.length;
    const prev = n >= 2 ? p.trail[n - 2] : { x: p.sx, y: p.sy };
    const ang = Math.atan2(p.y - prev.y, p.x - prev.x) || Math.atan2(p.ey - p.sy, p.ex - p.sx);
    const r = (p.big ? 14 : 10) * FX_K;
    // 1) стрик-хвост (аддитивно, сужается и светлеет к голове)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const t = p.trail[i]; if (t.a <= 0) continue;
      const f = (i + 1) / n;
      ctx.globalAlpha = t.a * 0.5 * f;
      ctx.fillStyle = i > n - 4 ? '#ffffff' : p.color;
      ctx.beginPath(); ctx.arc(t.x, t.y, r * (0.25 + f * 0.85), 0, Math.PI * 2); ctx.fill();
    }
    // 2) ореол вокруг головы
    ctx.globalAlpha = 1;
    const gl = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, r * 2.7);
    gl.addColorStop(0, hexA(p.color, 0.75)); gl.addColorStop(1, hexA(p.color, 0));
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // 3) тело снаряда — оформлено по стихии, ориентировано по полёту
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang);
    if (p.type === 'ice') {
      // острая сосулька-осколок + белое ядро
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.moveTo(r * 2.1, 0); ctx.lineTo(0, r * 0.6); ctx.lineTo(-r * 0.95, 0); ctx.lineTo(0, -r * 0.6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#eaffff';
      ctx.beginPath(); ctx.moveTo(r * 1.55, 0); ctx.lineTo(0, r * 0.3); ctx.lineTo(-r * 0.5, 0); ctx.lineTo(0, -r * 0.3); ctx.closePath(); ctx.fill();
    } else if (p.type === 'blood') {
      // кровавый шип-тёрн: колючее веретено + тёмное ядро
      ctx.fillStyle = '#8f1020';
      ctx.beginPath(); ctx.moveTo(r * 2.2, 0); ctx.lineTo(0, r * 0.7); ctx.lineTo(-r * 1.1, 0); ctx.lineTo(0, -r * 0.7); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#ff5a6a'; ctx.lineWidth = 1.6;   // боковые шипы
      for (let s = -1; s <= 1; s += 2) { ctx.beginPath(); ctx.moveTo(-r * 0.2, s * r * 0.3); ctx.lineTo(-r * 0.9, s * r * 0.9); ctx.stroke(); }
      ctx.fillStyle = '#ff8090';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2); ctx.fill();
    } else {
      // arcane-болт: вытянутое ядро-комета + вращающаяся 4-лучевая звезда
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.ellipse(0, 0, r * 1.5, r * 0.72, 0, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.rotate(p.spin + p.t * 9);
      ctx.fillStyle = hexA('#ffffff', 0.85);
      for (let s = 0; s < 4; s++) { ctx.rotate(Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r * 0.5, -r * 0.16); ctx.lineTo(r * 1.7, 0); ctx.lineTo(r * 0.5, r * 0.16); ctx.closePath(); ctx.fill(); }
      ctx.restore();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // 4) орбитальные искры вокруг снаряда
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const o of p.orbs) {
      const oa = o.ph + p.t * 12;
      ctx.globalAlpha = 0.8; ctx.fillStyle = p.type === 'ice' ? '#ffffff' : p.color;
      ctx.beginPath(); ctx.arc(p.x + Math.cos(oa) * o.r, p.y + Math.sin(oa) * o.r * 0.7, 2.1 * FX_K, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// ---------- заряд заклинания у рук мага (замах перед выбросом) ----------
const charges = [];
function spawnCharge(u, dur) {
  charges.push({ u, t: 0, dur: Math.max(0.12, dur), color: HIT_COLOR[u.def.id] || '#fff', ice: u.def.id === 'frostmourne' });
}
function updateCharges(dt) {
  for (const c of charges) c.t += dt;
  for (let i = charges.length - 1; i >= 0; i--) if (charges[i].t >= charges[i].dur || charges[i].u.hp <= 0) charges.splice(i, 1);
}
function drawCharges() {
  for (const c of charges) {
    const u = c.u, k = Math.min(1, c.t / c.dur), ds = depthScale(u.hy);
    const hx = u.x + u.face * 38 * ds, hy = u.y - BODY_ON * ds * 0.62;
    const R = (5 + k * 15) * ds, pulse = 0.6 + 0.4 * Math.sin(c.t * 30);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(hx, hy, 1, hx, hy, R);
    g.addColorStop(0, hexA('#ffffff', 0.9 * pulse));
    g.addColorStop(0.4, hexA(c.color, 0.85 * pulse));
    g.addColorStop(1, hexA(c.color, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(hx, hy, R, 0, Math.PI * 2); ctx.fill();
    // сходящиеся к руке искры
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.28 + c.t * 4, rr = R * 2.2 * (1 - k * 0.55);
      ctx.globalAlpha = 0.7 * (1 - k * 0.3); ctx.fillStyle = c.ice ? '#ffffff' : c.color;
      ctx.beginPath(); ctx.arc(hx + Math.cos(a) * rr, hy + Math.sin(a) * rr * 0.8, 1.8 * ds, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// ---------- статусы (баффы/дебаффы) ----------
// Цвет и значок есть у КАЖДОГО статуса, который может прийти из боя: раньше
// poison/evasion/thorns падали в дефолт drawStatusIcon и рисовались белым
// пятном, а silence/blind/haste обнулялись в mapServerStatus и не доходили
// до движка вовсе.
const STATUS_COLOR = {
  frozen: '#7fd8ff', slow: '#6fe3d2', rage: '#ff9a3c', curse: '#c77bff', regen: '#57e08a', vamp: '#ff6a6a',
  burn: '#ff5a2a', shield: '#9fd8ff', buff: '#ffcf5a', stun: '#ffe14a', taunt: '#ff8a3c', bleed: '#e03050', wither: '#c66',
  fortify: '#8fb4ff', expose: '#ff5aa0', immune: '#ffe9a8', mark: '#ff6a3c', sleep: '#b9a6ff',
  poison: '#6fcf97', silence: '#e85d5d', blind: '#9aa3ad', haste: '#8fe3c8', evasion: '#7ec8e8', thorns: '#8fd6a0',
};
function hasStatus(u, type) { return u.status.some((s) => s.type === type); }
function addStatus(u, type, n, amt) {
  // иммунитет к контролю: оглушение/заморозка не вешаются на защищённого
  if ((type === 'stun' || type === 'frozen') && u.status.some((x) => x.type === 'immune')) {
    floaters.push({ x: u.x, y: u.y - BODY_ON * 1.0, vy: -42, life: 1, immune: true });
    return;
  }
  const s = u.status.find((x) => x.type === type);
  if (s) { s.n = Math.max(s.n, n); if (amt != null) s.amt = Math.max(s.amt || 0, amt); }
  else u.status.push(amt != null ? { type, n, amt } : { type, n });
}
function addShield(u, amt, n) {   // щит с запасом поглощения
  const s = u.status.find((x) => x.type === 'shield');
  if (s) { s.amt = (s.amt || 0) + amt; s.n = Math.max(s.n, n); }
  else u.status.push({ type: 'shield', n, amt });
}
function healUnit(u, amt) {
  if (u.hp <= 0) return;
  if (hasStatus(u, 'wither')) amt = Math.round(amt * 0.4);   // иссушение — −60% лечения
  u.hp = Math.min(u.maxhp, u.hp + amt);
  floaters.push({ x: u.x, y: u.y - BODY_ON * 0.95, vy: -55, life: 1, dmg: amt, heal: true });
}
function lowestAlly(u) {
  const allies = units.filter((o) => o.side === u.side && o.hp > 0);
  return allies.sort((a, b) => (a.hp / a.maxhp) - (b.hp / b.maxhp))[0];
}
// ---------- красивый эффект восстановления (лечение) ----------
const heals = [];
function spawnHealFx(u) {
  // нисходящие золотые пёрышки-искры (осыпаются из крыльев)
  const motes = [];
  for (let i = 0; i < 14; i++) {
    motes.push({ dx: (Math.random() * 2 - 1) * 46, y0: -(0.3 + Math.random() * 0.7),
      sp: 40 + Math.random() * 70, size: 1.4 + Math.random() * 2.6, delay: 0.15 + Math.random() * 0.55,
      tw: Math.random() * 6, drift: (Math.random() * 2 - 1) * 20 });
  }
  heals.push({ u, t: 0, dur: 1.25, motes });
}
function updateHeals(dt) {
  for (const h of heals) h.t += dt;
  for (let i = heals.length - 1; i >= 0; i--) if (heals[i].t >= heals[i].dur || heals[i].u.hp <= 0) heals.splice(i, 1);
}
function drawHeals() {
  const GRN = '120,240,150', DEEP = '60,200,110';
  for (const h of heals) {
    const u = h.u, k = h.t / h.dur, dsc = depthScale(u.hy);
    const cx = u.x, footY = u.y, bodyC = u.y - BODY_ON * dsc * 0.5;
    const env = Math.sin(Math.min(1, k) * Math.PI);   // 0..1..0 огибающая
    // 1) зелёное кольцо света у ног
    const ringA = Math.max(0, 1 - k * 1.15);
    if (ringA > 0) {
      const R = 80 * dsc * (0.35 + k * 0.9);
      const g = ctx.createRadialGradient(cx, footY, 2, cx, footY, R);
      g.addColorStop(0, `rgba(210,255,220,${ringA * 0.6})`);
      g.addColorStop(0.55, `rgba(${DEEP},${ringA * 0.3})`);
      g.addColorStop(1, `rgba(${DEEP},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, footY, R, R * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    }
    // 2) мягкое зелёное сияние вокруг тела
    const auraA = env * 0.32;
    if (auraA > 0) {
      const AR = BODY_ON * dsc * 0.66;
      const ag = ctx.createRadialGradient(cx, bodyC, 4, cx, bodyC, AR);
      ag.addColorStop(0, `rgba(200,255,215,${auraA})`);
      ag.addColorStop(1, `rgba(${GRN},0)`);
      ctx.fillStyle = ag; ctx.beginPath(); ctx.arc(cx, bodyC, AR, 0, Math.PI * 2); ctx.fill();
    }
    // 3) ДРЕВО ЖИЗНИ — зелёное древо прорастает из-под ног героя и распускается
    if (VFX.heal && IMG[VFX.heal.src]) {
      const size = BODY_ON * dsc * 1.4;
      const a = Math.min(1, 0.6 + env * 0.5);
      // корни спрайта у ног, крона растёт вверх вокруг тела
      drawSheetFrame(VFX.heal, cx, footY - size * 0.42, size, Math.min(0.999, k), 0, a, 'lighter');
    }
    // 4) восходящие зелёные искры-споры
    ctx.globalCompositeOperation = 'lighter';
    for (const p of h.motes) {
      const lt = Math.max(0, h.t - p.delay); if (lt <= 0) continue;
      const y = footY - p.sp * lt * dsc;   // поднимаются вверх
      const px = cx + (p.dx + Math.sin(lt * 3 + p.tw) * p.drift) * dsc;
      const a = Math.max(0, 1 - lt / 0.95) * (0.6 + 0.4 * Math.sin(lt * 10 + p.tw));
      if (a <= 0) continue;
      ctx.globalAlpha = a; ctx.fillStyle = `rgb(${GRN})`;
      ctx.beginPath(); ctx.arc(px, y, p.size * dsc, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = a * 0.5; ctx.fillStyle = '#e0ffe8';
      ctx.beginPath(); ctx.arc(px, y, p.size * dsc * 0.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
}
// ---------- воскрешение павшего союзника (ульта Соулбиндера) ----------
function reviveUnit(u, frac) {
  if (!u || u.hp > 0) return false;
  u.hp = Math.max(1, Math.round(u.maxhp * frac));
  u.hpShown = u.hp;
  u.deathFx = false; u.alpha = 1; u.st = 'idle';
  u.anim = null; u.frame = 0; u.hitDone = false; u.isSuper = false;
  u.ability = null; u.targets = []; u.target = null;
  u.status.length = 0; u.flash = 0.7; u.t = 0; u.dur = 0;
  spawnSoulGate(u); spawnHealFx(u);
  return true;
}
// зелёный портал душ у ног воскрешаемого
const soulgates = [];
function spawnSoulGate(u) {
  const dsc = depthScale(u.hy), souls = [];
  for (let i = 0; i < 22; i++) {
    souls.push({ ang: Math.random() * Math.PI * 2, r0: 20 + Math.random() * 55, sp: 60 + Math.random() * 130,
      size: 2 + Math.random() * 4, delay: Math.random() * 0.5, tw: Math.random() * 6, wob: 0.6 + Math.random() * 1.2 });
  }
  soulgates.push({ x: u.x, y: u.y, dsc, t: 0, dur: 1.4, souls });
  shake = Math.max(shake, 10);
}
function updateSoulGates(dt) {
  for (const g of soulgates) g.t += dt;
  for (let i = soulgates.length - 1; i >= 0; i--) if (soulgates[i].t >= soulgates[i].dur) soulgates.splice(i, 1);
}
function drawSoulGates() {
  for (const g of soulgates) {
    const k = g.t / g.dur, dsc = g.dsc, cx = g.x, footY = g.y;
    ctx.save();
    // 1) восходящий столб зелёного света
    const beamA = Math.max(0, Math.sin(k * Math.PI)) * 0.8;
    if (beamA > 0) {
      const bw = 70 * dsc * (0.5 + k * 0.5), bh = BODY_ON * dsc * 2.1;
      const bg = ctx.createLinearGradient(cx, footY, cx, footY - bh);
      bg.addColorStop(0, `rgba(120,255,170,${beamA})`);
      bg.addColorStop(0.5, `rgba(70,220,130,${beamA * 0.4})`);
      bg.addColorStop(1, 'rgba(70,220,130,0)');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.moveTo(cx - bw * 0.5, footY); ctx.lineTo(cx + bw * 0.5, footY);
      ctx.lineTo(cx + bw * 0.28, footY - bh); ctx.lineTo(cx - bw * 0.28, footY - bh); ctx.closePath(); ctx.fill();
    }
    // 2) вращающийся портал-кольцо у земли
    const ringA = Math.max(0, 1 - k * 1.1);
    if (ringA > 0) {
      const R = 92 * dsc * (0.4 + k * 0.85);
      const rg = ctx.createRadialGradient(cx, footY, 4, cx, footY, R);
      rg.addColorStop(0, `rgba(170,255,200,${ringA * 0.7})`);
      rg.addColorStop(0.55, `rgba(80,225,140,${ringA * 0.4})`);
      rg.addColorStop(1, 'rgba(80,225,140,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(cx, footY, R, R * 0.36, 0, 0, Math.PI * 2); ctx.fill();
      // руны по кольцу
      ctx.globalAlpha = ringA; ctx.strokeStyle = '#c9ffdd'; ctx.lineWidth = 2 * dsc;
      ctx.beginPath(); ctx.ellipse(cx, footY, R * 0.72, R * 0.26, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // 3) восходящие души
    ctx.globalCompositeOperation = 'lighter';
    for (const s of g.souls) {
      const lt = Math.max(0, g.t - s.delay); if (lt <= 0) continue;
      const rise = s.sp * lt * dsc;
      const wob = Math.sin(lt * 5 + s.tw) * 14 * s.wob * dsc;
      const px = cx + Math.cos(s.ang) * s.r0 * dsc * (1 - k * 0.5) + wob;
      const py = footY - rise;
      const a = Math.max(0, 1 - lt / 1.1) * (0.6 + 0.4 * Math.sin(lt * 8 + s.tw));
      if (a <= 0) continue;
      ctx.globalAlpha = a; ctx.fillStyle = '#a9ffc9';
      ctx.beginPath(); ctx.arc(px, py, s.size * dsc, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = a * 0.5; ctx.fillStyle = '#e6fff0';
      ctx.beginPath(); ctx.arc(px, py, s.size * dsc * 0.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// постоянная аура регена (пока активен статус 'regen' — лечение по раундам)
function drawRegenAuras() {
  const now = performance.now() / 1000;
  for (const u of units) {
    if (u.hp <= 0 || !hasStatus(u, 'regen')) continue;
    const dsc = depthScale(u.hy), cx = u.x, footY = u.y;
    const pulse = 0.5 + 0.5 * Math.sin(now * 3 + u.hx);
    ctx.save();
    // мягкое пульсирующее свечение у ног
    ctx.globalAlpha = 0.16 + 0.12 * pulse;
    const R = 62 * dsc;
    const g = ctx.createRadialGradient(cx, footY, 2, cx, footY, R);
    g.addColorStop(0, 'rgba(150,255,175,0.55)'); g.addColorStop(1, 'rgba(120,235,150,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, footY, R, R * 0.34, 0, 0, Math.PI * 2); ctx.fill();
    // редкие восходящие искры
    for (let i = 0; i < 3; i++) {
      const ph = (now * 0.55 + i * 0.34 + u.hx * 0.013) % 1;
      const y = footY - ph * BODY_ON * dsc * 1.05, a = (1 - ph) * 0.5;
      const dx = Math.sin(i * 2 + u.hx + ph * 6) * 30 * dsc;
      ctx.globalAlpha = a; ctx.fillStyle = i % 2 ? '#ffe28a' : '#9dffb2';
      ctx.beginPath(); ctx.arc(cx + dx, y, 2.4 * dsc, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// сине-голубой энергетический пузырь-барьер вокруг героя со щитом
function drawShieldAuras() {
  const now = performance.now() / 1000;
  for (const u of units) {
    if (u.hp <= 0) continue;
    const sh = u.status.find((s) => s.type === 'shield');
    if (!sh || !(sh.amt > 0)) continue;
    const dsc = depthScale(u.hy);
    const cx = u.x, cy = u.y - BODY_ON * dsc * 0.46, footY = u.y;
    const flash = u.shieldFlash || 0;                          // вспышка при поглощении удара
    const pulse = 0.5 + 0.5 * Math.sin(now * 2.6 + u.hx);
    const size = BODY_ON * dsc * (1.28 + flash * 0.06);
    const hex = shieldHexOf(u);   // цвет барьера под стихию героя
    ctx.save();
    // 1) лёгкая тень-опора на земле
    ctx.globalAlpha = 0.2 + flash * 0.2;
    ctx.fillStyle = hexA(hex, 0.5);
    ctx.beginPath(); ctx.ellipse(cx, footY, size * 0.34, size * 0.1, 0, 0, Math.PI * 2); ctx.fill();
    // 2) сам пузырь (полупрозрачная сфера + ободок) в цвете стихии — герой виден сквозь
    const bub = getTintedShield(hex) || VFX.shield;
    if (bub && (bub.img || IMG[bub.src])) {
      ctx.globalAlpha = Math.min(1, 0.62 + 0.14 * pulse + flash * 0.35);
      drawSheetFrame(bub, cx, cy, size, 0, now * 0.25, ctx.globalAlpha, null);
      if (flash > 0.02) {   // при ударе — аддитивная вспышка ободка
        drawSheetFrame(bub, cx, cy, size, 0, now * 0.25, flash * 0.7, 'lighter');
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// тик статусов раз в раунд: DOT/реген и уменьшение длительности
function tickStatuses() {
  for (const side of ['left', 'right']) {
    const druid = units.find((o) => o.side === side && o.hp > 0 && hasPassive(o, 'naturebond'));
    if (druid) for (const al of units) if (al.side === side && al.hp > 0) healUnit(al, Math.round(al.maxhp * 0.03));
    for (const u of units) if (u.side === side && u.hp > 0 && hasPassive(u, 'moonborn')) healUnit(u, Math.round(u.maxhp * 0.04));
    const paladin = units.find((o) => o.side === side && o.hp > 0 && hasPassive(o, 'valor'));
    if (paladin) { const low = units.filter((a) => a.side === side && a.hp > 0).sort((a, b) => a.hp / a.maxhp - b.hp / b.maxhp)[0]; if (low) healUnit(low, Math.round(paladin.maxhp * 0.03)); }
    const oracle = units.find((o) => o.side === side && o.hp > 0 && hasPassive(o, 'starblessing'));
    if (oracle) for (const al of units) if (al.side === side && al.hp > 0) healUnit(al, Math.round(al.maxhp * 0.02));
  }
  for (const u of units) {
    if (u.hp <= 0) { u.status.length = 0; continue; }
    for (const s of u.status) {
      if (s.type === 'curse') { const d = Math.round(u.maxhp * 0.02); u.hp = Math.max(0, u.hp - d);
        floaters.push({ x: u.x, y: u.y - BODY_ON * 0.78, vy: -50, life: 1, dmg: d, dot: true }); }
      if (s.type === 'burn') { const d = Math.round(u.maxhp * 0.035); u.hp = Math.max(0, u.hp - d);   // горение сильнее проклятия
        floaters.push({ x: u.x, y: u.y - BODY_ON * 0.78, vy: -50, life: 1, dmg: d, dot: true, fire: true });
        spawnImpact(u.x, u.y - BODY_ON * depthScale(u.hy) * 0.5, { color: '#ff5a2a' }); }
      if (s.type === 'bleed') { const d = Math.round(u.maxhp * 0.03); u.hp = Math.max(0, u.hp - d);    // кровотечение
        floaters.push({ x: u.x, y: u.y - BODY_ON * 0.78, vy: -50, life: 1, dmg: d, dot: true, blood: true });
        spawnImpact(u.x, u.y - BODY_ON * depthScale(u.hy) * 0.5, { color: '#e03050' }); }
      if (s.type === 'regen') healUnit(u, Math.round(u.maxhp * 0.03));
    }
    // frozen/stun не тикают здесь (снимаются при пропуске хода)
    u.status = u.status.filter((s) => { if (s.type === 'frozen' || s.type === 'stun') return true; s.n -= 1; return s.n > 0; });
  }
}

function updateUnit(u, dt) {
  u.flash = Math.max(0, u.flash - dt);   // затухает всегда, в т.ч. у погибших
  u.hurt = Math.max(0, u.hurt - dt);
  if (u.ox) { u.ox *= Math.max(0, 1 - dt * 9); if (Math.abs(u.ox) < 0.3) u.ox = 0; }  // отдача гаснет
  if (u.shieldFlash) u.shieldFlash = Math.max(0, u.shieldFlash - dt * 3);              // вспышка барьера гаснет
  if (u.hpShown == null) u.hpShown = u.hp;                                            // HP-хвост
  if (u.hpShown > u.hp) u.hpShown = Math.max(u.hp, u.hpShown - u.maxhp * 0.7 * dt);
  else u.hpShown = u.hp;
  if (u.hp <= 0) {
    if (!u.deathFx) { u.deathFx = true; spawnDeath(u); }   // эффект гибели один раз
    u.st = 'dead'; u.flash = 0; u.alpha = Math.max(0, u.alpha - dt * 1.2); return;
  }

  if (u.st === 'idle') {
    return; // атаку запускает планировщик очереди, не сам юнит
  }

  if (u.st === 'approach') {
    u.t += dt; const k = Math.min(1, u.t / u.dur);
    let tx, ty;
    const ens = enemiesOf(u);
    const aoe = u.ability && (u.ability.target === 'all' || u.ability.target === 'two');
    const REACH = 160 * FX_K;   // почти вплотную к врагу (240 бил издалека, 185 всё ещё далековато)
    if (aoe && ens.length) {
      // подходим к ближнему врагу строя и бьём всех — но НЕ лезем в центр строя,
      // остаёмся на своей линии (ty), иначе спрайт наступает на врагов
      const nearHx = u.face > 0 ? Math.min(...ens.map((e) => e.hx)) : Math.max(...ens.map((e) => e.hx));
      tx = nearHx - u.face * REACH; ty = u.hy;
    } else if (u.target) {
      tx = u.target.hx - u.face * REACH; ty = u.target.hy;   // дистанция удара в масштабе сцены — стоим рядом, не наезжаем
    } else { tx = u.hx; ty = u.hy; }
    u.x = u.hx + (tx - u.hx) * ease(k);
    u.y = u.hy + (ty - u.hy) * ease(k);
    if (k >= 1) { u.st = 'attack'; u.t = 0; u.frame = 0; u.dur = u.anim ? (u.anim.frames / u.anim.fps) : 0.45; }
    return;
  }

  if (u.st === 'attack') {
    u.t += dt;
    if (u.anim) {
      u.frame = Math.min(u.anim.frames - 1, Math.floor(u.t * u.anim.fps));
      let hitT = (u.anim.hit ?? Math.floor(u.anim.frames * 0.5)) / u.anim.fps;
      // маги/снаряды выпускают эффект в начале движения (не на середине) — иначе спрайт «обрывается»
      const vfx = u.ability && u.ability.vfx;
      if (vfx === 'proj' || vfx === 'shards' || vfx === 'storm' || vfx === 'meteors') {
        hitT = Math.min(hitT, (u.anim.frames * 0.28) / u.anim.fps);
      }
      if (!u.hitDone && u.t >= hitT) { u.hitDone = true; releaseHit(u); }
    } else {
      // нет листа: короткий выпад, урон в середине
      if (!u.hitDone && u.t >= u.dur * 0.5) { u.hitDone = true; releaseHit(u); }
    }
    if (u.t >= u.dur) {
      // Назад отходит ТОЛЬКО тот, кто подходил бить. Каст/бафф остаётся на месте
      // (u.approached=false) — иначе герой «сдаёт назад» после каста.
      u.st = u.approached ? 'return' : 'idle';
      u.t = 0; u.dur = 0.28;
    }
    return;
  }

  if (u.st === 'return') {
    u.t += dt; const k = Math.min(1, u.t / u.dur);
    u.x = u.x + (u.hx - u.x) * ease(k);
    u.y = u.y + (u.hy - u.y) * ease(k);
    if (k >= 1) { u.st = 'idle'; u.x = u.hx; u.y = u.hy; }
    return;
  }
}

function ease(k) { return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }

// ---------- отрисовка ----------
let bgKey = 'forest';

// Карта активной сцены. Чужую НЕ подставляем: альбомная, растянутая на
// вертикальное поле, и была «не тем фоном». Если своей ещё нет (таймаут сети,
// вытеснение) — докачиваем её (не чаще раза в 3 с) и пока рисуем заливку.
const bgRetryAt = {};
function sceneBgImage() {
  const src = BACKGROUNDS[bgKey + SCENES[sceneKey].bg] || BACKGROUNDS[bgKey];
  if (IMG[src]) return IMG[src];
  const now = performance.now();
  if (now >= (bgRetryAt[src] || 0)) {
    bgRetryAt[src] = now + 3000;
    loadImgShared(src).then((im) => { if (im) IMG[src] = im; }).catch(() => {});
  }
  return null;
}

function draw() {
  ctx.setTransform(RENDER_K, 0, 0, RENDER_K, 0, 0);   // мировые единицы → пиксели канваса
  ctx.clearRect(0, 0, CW, CH);
  ctx.translate(offX, offY);        // сцена 1280×720 по центру канваса любой формы
  let sx = 0, sy = 0;
  if (shake > 0.4) { sx = (Math.random() - .5) * shake; sy = (Math.random() - .5) * shake; }
  ctx.save(); ctx.translate(sx, sy);

  // камера: наезд к кастеру во время супера
  ctx.translate(W / 2, H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  // фон активной сцены (у вертикальной — своя карта)
  drawSceneBg(sceneBgImage());

  // затемнение сцены во время супера (spotlight — герои поверх остаются яркими)
  if (cineDur > 0) {
    const d = 0.5 * Math.sin(Math.min(1, cineT / cineDur) * Math.PI);
    ctx.fillStyle = `rgba(6,4,12,${d})`; ctx.fillRect(-60, -60, W + 120, H + 120);
  }

  drawMotes(false);   // частицы позади героев
  drawLavas();   // след лавы на земле — за героями

  // юниты по глубине (выше на экране = дальше -> рисуем раньше)
  statusHits = [];   // пересобираем рамки бейджей статусов каждый кадр
  viewX = cam.x; viewY = cam.y; viewZoom = cam.zoom; viewSX = sx; viewSY = sy;
  const order = [...units].sort((a, b) => a.y - b.y);
  for (const u of order) drawUnit(u);

  // эффекты поверх героев
  drawRegenAuras();
  drawShieldAuras();
  drawHeals();
  drawAuras();        // анимированные баф/воскрешение ауры (craftpix)
  drawSoulGates();
  drawSuperNovae();   // сигнатурные супер-эффекты героев
  drawWaves();
  drawHoly();
  drawFireWhirl();
  drawWaterVortex();
  drawShards();
  drawMeteors();   // падающие огненные камни
  drawSlashes();   // взмахи оружия
  drawStorms();    // молнии Storm Herald
  drawCharges();   // заряд заклинания у рук
  drawProjectiles();
  drawDeaths();    // души/пепел павших
  drawImpacts();
  // На итоге цифры добивания гаснут — не лезут поверх надписи победы.
  if (!over || overT < 0.25) for (const f of floaters) drawFloater(f);
  drawMotes(true);   // частицы перед героями (парой ярких)

  ctx.restore();
  // интерфейс — в координатах ОКНА (CW×CH, прижат к краям экрана), а не сцены:
  // вертикальное поле в 3 раза выше кадра, полосы команд ушли бы за экран
  ctx.setTransform(RENDER_K, 0, 0, RENDER_K, 0, 0);
  drawVignette();
  drawHUD();
  drawSuperFx();
  if (over) drawOutcome();
}

// вспышка экрана + баннер названия навыка при супере
function drawSuperFx() {
  if (superFlash > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = superFlash * 0.45;
    ctx.fillStyle = superFlashColor;
    ctx.fillRect(0, 0, CW, CH);
    ctx.restore();
  }
  if (banner) {
    const k = banner.t / banner.dur;
    const a = k < 0.12 ? k / 0.12 : (k > 0.72 ? Math.max(0, 1 - (k - 0.72) / 0.28) : 1);
    const scale = 0.82 + Math.min(1, k / 0.12) * 0.18;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(CW / 2, CH * 0.24);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '900 46px Georgia, serif';
    ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(0,0,0,.9)';
    ctx.strokeText(banner.text, 0, 0);
    const g = ctx.createLinearGradient(0, -26, 0, 26);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, banner.color);
    ctx.fillStyle = g; ctx.fillText(banner.text, 0, 0);
    ctx.restore();
  }
}

// ---------- атмосфера: частицы, виньетка, камера ----------
function updateMotes(dt) {
  if (!motes.length) initMotes();
  for (const m of motes) {
    m.y -= (6 + m.z * 12) * dt;                       // всплывают вверх
    m.x += (m.drift + Math.sin(performance.now() / 1000 + m.ph) * 6) * dt;
    if (m.y < -10) { m.y = H + 10; m.x = Math.random() * W; }
    if (m.x < -10) m.x = W + 10; else if (m.x > W + 10) m.x = -10;
  }
}
function drawMotes(front) {
  if (!motes.length) return;
  const desert = bgKey === 'desert';
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const m of motes) {
    if (!!m.front !== !!front) continue;
    const r = m.z * (front ? 2.6 : 1.8);
    const a = (front ? 0.5 : 0.32) * m.z;
    ctx.globalAlpha = a;
    ctx.fillStyle = desert ? 'rgba(255,210,140,1)' : 'rgba(190,240,205,1)';
    ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}
function drawVignette() {
  const g = ctx.createRadialGradient(CW / 2, CH * 0.46, CH * 0.30, CW / 2, CH * 0.5, CH * 0.82);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH);
}
// Держим видимое окно внутри карты: мир → канвас идёт как
// canvas = off + (W/2,H/2) + zoom*(world − cam), отсюда границы по cam.
function clampCamTarget() {
  const z = camTarget.zoom || 1;
  const ax = offX + W / 2, bx = CW - offX - W / 2;
  const ay = offY + H / 2, by = CH - offY - H / 2;
  const loX = ax / z, hiX = W - bx / z;
  camTarget.x = loX <= hiX ? Math.min(Math.max(camTarget.x, loX), hiX) : W / 2 - (bx - ax) / (2 * z);
  const loY = ay / z, hiY = H - by / z;
  camTarget.y = loY <= hiY ? Math.min(Math.max(camTarget.y, loY), hiY) : H / 2 - (by - ay) / (2 * z);
}
function updateCinematic(dt) {
  if (cineDur > 0) {
    cineT += dt;
    const k = Math.min(1, cineT / cineDur);
    timeScale = 1 - 0.5 * Math.sin(k * Math.PI);          // лёгкое слоу-мо в середине
    if (cineT >= cineDur) { cineDur = 0; camTarget.x = W / 2; camTarget.y = H / 2; camTarget.zoom = 1; }
  } else timeScale = 1;
  const s = 1 - Math.pow(0.0015, dt);                     // сглаживание к цели
  cam.x += (camTarget.x - cam.x) * s;
  cam.y += (camTarget.y - cam.y) * s;
  cam.zoom += (camTarget.zoom - cam.zoom) * s;
}

function drawCover(im) {
  const s = Math.max((W + 40) / im.width, (H + 40) / im.height);
  const w = im.width * s, h = im.height * s;
  ctx.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
}

// Фон сцены + достройка свободных полей, когда канвас не 16:9 (вертикальный
// телефон). Поля заливаем ПРОДОЛЖЕНИЕМ той же картинки: тянем её крайние
// строки/столбцы наружу — стыка не видно, и ни фон, ни герои не сдвигаются.
// Фон сцены. Канвас может быть не 16:9 (layoutStage подгоняет его под кадр),
// поэтому картинку растягиваем на весь канвас — сцена и герои остаются на своих
// мировых координатах, меняется только видимая область.
function drawSceneBg(im) {
  const x0 = -offX, y0 = -offY, x1 = CW - offX, y1 = CH - offY;   // края канваса в мир-координатах
  if (!im) { ctx.fillStyle = '#2a2018'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); return; }
  const s = Math.max((W + 40) / im.width, (H + 40) / im.height);
  const w = im.width * s, h = im.height * s;
  ctx.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
}

// Псевдо-перспектива: чем ниже на экране (ближе), тем крупнее; выше (дальше) — мельче.
// Компенсирует ощущение, что дальние герои «выше» передних.
// DEPTH теперь берётся из активной сцены (SCENES.land / SCENES.port)
function depthScale(y) {
  const t = (y - DEPTH.yBack) / (DEPTH.yFront - DEPTH.yBack);
  return DEPTH.sBack + (DEPTH.sFront - DEPTH.sBack) * Math.max(0, Math.min(1, t));
}

function drawUnit(u) {
  const dsc = depthScale(u.hy);   // размер по «домашней» строке — не меняется при выпаде
  // какой лист рисуем: атака/супер по кадру u.frame, иначе — петля idle-листа
  let sheet = null, sheetFrame = 0;
  if (u.st === 'attack' && u.anim) {
    sheet = u.anim; sheetFrame = u.frame;
  } else {
    const idle = u.def.sheets.idle;
    if (idle && IMG[idle.src]) {
      sheet = idle;
      sheetFrame = Math.floor(performance.now() / 1000 * idle.fps + u.hx) % idle.frames;
    }
  }
  const img = sheet ? IMG[sheet.src] : null;
  const ux = u.x + (u.ox || 0);   // + отдача/рывок
  ctx.save();
  // командное свечение под ногами
  if (u.alpha > 0.02) {
    const gr = ctx.createRadialGradient(ux, u.y, 2, ux, u.y, 66 * dsc);
    const c = u.side === 'left' ? '120,225,150' : '230,110,110';
    gr.addColorStop(0, `rgba(${c},${u.alpha * 0.34})`); gr.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(ux, u.y, 66 * dsc, 20 * dsc, 0, 0, Math.PI * 2); ctx.fill();
  }
  // тень-эллипс
  ctx.globalAlpha = u.alpha * 0.35;
  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.ellipse(ux, u.y, 60 * dsc, 16 * dsc, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = u.alpha;

  // «дыхание» в простое: у статичной стойки заметнее, у анимированной — чуть-чуть
  const hasIdleSheet = u.def.sheets.idle && IMG[u.def.sheets.idle.src];
  const bob = (u.st === 'idle')
    ? Math.sin(performance.now() / (hasIdleSheet ? 520 : 400) + u.hx) * (hasIdleSheet ? 2.2 : 4)
    : 0;
  ctx.translate(ux, u.y - bob);
  ctx.scale(u.face, 1);
  if (u.st === 'dead') { const cl = 0.55 + 0.45 * u.alpha; ctx.scale(1, cl); ctx.rotate((1 - u.alpha) * 0.14); }  // оседание
  if (u.hurt > 0) ctx.translate((Math.random() - .5) * 6, 0);

  if (img && sheet) {
    // cw×ch — ИСХОДНЫЙ кадр листа: у обрезанных листов (crop) раскладка считается
    // по нему, а рисуется только ячейка обрезки на своём месте (sheet-geom.js)
    const { fw: cw, fh: ch } = sheetGeom(sheet, img);
    // Габариты листа из sheet-fit.js: k — осторожная поправка размера (лист атаки
    // нарисован мельче стойки), bottom — линия ног, cx — центр тела. Позы вроде
    // прыжка-приседа не трогаются: там замеры расходятся и k = 1.
    const fit = SHEET_FIT[sheet.src];
    const sc = SPRITE_H / ch * (fit ? fit.k : 1) * dsc * (HERO_SCALE[u.def.id] || 1);
    const dw = cw * sc, dh = ch * sc;
    const foot = (fit ? (ch - fit.bottom) : (FOOT_PAD[u.def.id] == null ? 17 : FOOT_PAD[u.def.id])) * sc;
    const offCx = fit ? (fit.cx - cw / 2) * sc : 0;   // центр тела на позицию героя
    // полпикселя внутрь: без этого при увеличении в кадр затягивает соседний кадр листа
    const r = frameDrawRect(sheet, img, sheetFrame, 0.5, -dw / 2 - offCx, -dh + foot, dw, dh);
    ctx.drawImage(img, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]);
    if (u.flash > 0) {
      // светлеет только персонаж (прозрачные области ничего не добавляют — фон не белим)
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = u.alpha * Math.min(1, u.flash * 2);
      ctx.drawImage(img, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = u.alpha;
    }
  } else {
    // статичная стойка из портрета
    const p = IMG[u.def.portrait];
    if (p) {
      const sc = SPRITE_H / p.height * dsc * (HERO_SCALE[u.def.id] || 1);
      const dw = p.width * sc, dh = p.height * sc;
      const lunge = (u.st === 'attack' && !u.hitDone) ? -14 : 0;
      ctx.drawImage(p, -dw / 2, -dh + (u.st === 'attack' ? -6 : 0) + lunge * 0, dw, dh);
      if (u.flash > 0) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = u.alpha * Math.min(1, u.flash * 2);
        ctx.drawImage(p, -dw / 2, -dh, dw, dh);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = u.alpha;
      }
    } else {
      ctx.fillStyle = u.side === 'left' ? '#c33' : '#33c';
      ctx.fillRect(-40, -SPRITE_H, 80, SPRITE_H);
    }
  }
  ctx.restore();

  drawBars(u);
}

function drawBars(u) {
  if (u.hp <= 0) return;
  const dsc = depthScale(u.hy);
  // Мировых единиц в одном CSS-пикселе экрана (с учётом зума камеры). Только
  // увеличиваем: на десктопе (масштаб ≥ 1) интерфейс остаётся прежним.
  const hudK = Math.max(1, 1 / Math.max(0.05, cssPerUnit * (cam.zoom || 1)));
  const bw = Math.max(92 * dsc, 60 * hudK);                // полоса HP ≥ 60 CSS px
  const bh = Math.max(8, 6 * hudK);                        // и ≥ 6 CSS px в высоту
  const bx = u.x - bw / 2, by = u.y - BODY_ON * dsc - 18 - (bh - 8);
  // hp
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
  const hpf = u.hp / u.maxhp;
  const shownf = Math.max(hpf, (u.hpShown ?? u.hp) / u.maxhp);
  ctx.fillStyle = 'rgba(255,238,170,0.9)';        // «хвост» недавнего урона
  ctx.fillRect(bx, by, bw * shownf, bh);
  ctx.fillStyle = u.side === 'left' ? '#39d353' : '#e5484d';
  ctx.fillRect(bx, by, bw * hpf, bh);
  // КД способностей — пипсы (по одному на каждую), золото = готова
  const abs = u.def.abilities || [];
  if (abs.length) {
    const gapP = 2 * Math.min(hudK, 2);
    const pw = (bw - (abs.length - 1) * gapP) / abs.length;
    const ph = Math.max(2.5, 3 * hudK);                    // точки КД ≥ 3 CSS px
    abs.forEach((a, i) => {
      const px = bx + i * (pw + gapP), ready = abilityReady(u, a);
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(px - 0.5, by + bh + 1, pw + 1, ph + 1.5);
      ctx.fillStyle = ready ? (a.ult ? '#ffd24a' : '#7fe0a0') : '#4a6a9a';
      ctx.fillRect(px, by + bh + 2, pw, ph);
    });
  }
  // баффы/дебаффы над HP — квадратными бейджами (векторные значки, без эмодзи).
  // Не больше трёх бейджей + «+N»: шире полосы HP они налезали на соседей.
  if (u.status.length) {
    ctx.save();
    const sq = Math.max(20, 16 * hudK), gap = 3 * Math.min(hudK, 2);
    const MAX_BADGES = 3;
    const shown = u.status.slice(0, MAX_BADGES);
    const extra = u.status.length - shown.length;
    const slots = shown.length + (extra > 0 ? 1 : 0);
    const startX = u.x - (slots * (sq + gap) - gap) / 2;
    const sy = by - sq - 5 * Math.min(hudK, 2);
    shown.forEach((s, i) => {
      const sx = startX + i * (sq + gap);
      const col = STATUS_COLOR[s.type] || '#fff';
      ctx.fillStyle = 'rgba(12,10,8,0.92)'; roundRect(sx, sy, sq, sq, sq * 0.2); ctx.fill();
      ctx.lineWidth = Math.max(2, sq * 0.1); ctx.strokeStyle = col; roundRect(sx + 1, sy + 1, sq - 2, sq - 2, sq * 0.15); ctx.stroke();
      drawStatusIcon(s.type, sx + sq / 2, sy + sq / 2, sq * 0.3, col);
      statusHits.push({ x: sx, y: sy, w: sq, h: sq, type: s.type, amt: s.amt, n: s.n });
    });
    if (extra > 0) {
      const sx = startX + shown.length * (sq + gap);
      ctx.fillStyle = 'rgba(12,10,8,0.92)'; roundRect(sx, sy, sq, sq, sq * 0.2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(sq * 0.5)}px system-ui, sans-serif`;
      ctx.fillText(`+${extra}`, sx + sq / 2, sy + sq / 2 + 1);
    }
    ctx.restore();
  }
}

// векторный значок статуса (быстрее эмодзи)
function drawStatusIcon(type, cx, cy, r, col) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
  if (type === 'frozen') {
    for (let i = 0; i < 3; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(0, r);
      ctx.moveTo(0, -r); ctx.lineTo(r * 0.4, -r * 0.55); ctx.moveTo(0, -r); ctx.lineTo(-r * 0.4, -r * 0.55);
      ctx.stroke();
    }
  } else if (type === 'slow') {
    ctx.beginPath(); ctx.moveTo(-r, -r * 0.5); ctx.lineTo(r, -r * 0.5); ctx.lineTo(0, r * 0.85); ctx.closePath(); ctx.fill();
  } else if (type === 'rage') {
    ctx.beginPath(); ctx.moveTo(-r, r * 0.5); ctx.lineTo(r, r * 0.5); ctx.lineTo(0, -r * 0.85); ctx.closePath(); ctx.fill();
  } else if (type === 'regen') {
    ctx.fillRect(-r * 0.28, -r * 0.95, r * 0.56, r * 1.9); ctx.fillRect(-r * 0.95, -r * 0.28, r * 1.9, r * 0.56);
  } else if (type === 'vamp') {
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.75, r * 0.25); ctx.lineTo(-r * 0.75, r * 0.25); ctx.closePath();
    ctx.arc(0, r * 0.25, r * 0.72, 0, Math.PI * 2); ctx.fill();
  } else if (type === 'curse') {
    ctx.beginPath(); ctx.arc(0, -r * 0.1, r * 0.78, Math.PI, 0); ctx.lineTo(r * 0.5, r * 0.5); ctx.lineTo(-r * 0.5, r * 0.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#12100a';
    ctx.beginPath(); ctx.arc(-r * 0.32, -r * 0.12, r * 0.22, 0, Math.PI * 2); ctx.arc(r * 0.32, -r * 0.12, r * 0.22, 0, Math.PI * 2); ctx.fill();
  } else if (type === 'burn') {                 // пламя
    ctx.beginPath(); ctx.moveTo(0, -r * 1.05);
    ctx.bezierCurveTo(r * 0.85, -r * 0.15, r * 0.5, r * 0.95, 0, r);
    ctx.bezierCurveTo(-r * 0.5, r * 0.95, -r * 0.85, -r * 0.15, 0, -r * 1.05); ctx.fill();
  } else if (type === 'shield') {               // щит
    ctx.beginPath(); ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.82, -r * 0.5); ctx.lineTo(r * 0.82, r * 0.2);
    ctx.quadraticCurveTo(r * 0.82, r * 0.9, 0, r * 1.05);
    ctx.quadraticCurveTo(-r * 0.82, r * 0.9, -r * 0.82, r * 0.2);
    ctx.lineTo(-r * 0.82, -r * 0.5); ctx.closePath(); ctx.fill();
  } else if (type === 'buff') {                 // двойной шеврон вверх (усиление)
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, r * 0.15); ctx.lineTo(0, -r * 0.6); ctx.lineTo(r * 0.75, r * 0.15);
    ctx.moveTo(-r * 0.75, r * 0.75); ctx.lineTo(0, 0); ctx.lineTo(r * 0.75, r * 0.75); ctx.stroke();
  } else if (type === 'stun') {                 // звёздочки-оглушение
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 - Math.PI / 2, sx = Math.cos(a) * r * 0.62, sy = Math.sin(a) * r * 0.62, k = r * 0.34;
      ctx.beginPath(); ctx.moveTo(sx, sy - k); ctx.lineTo(sx + k * 0.32, sy); ctx.lineTo(sx, sy + k); ctx.lineTo(sx - k * 0.32, sy); ctx.closePath();
      ctx.moveTo(sx - k, sy); ctx.lineTo(sx, sy - k * 0.32); ctx.lineTo(sx + k, sy); ctx.lineTo(sx, sy + k * 0.32); ctx.closePath(); ctx.fill();
    }
  } else if (type === 'taunt') {                // мишень-провокация
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.moveTo(0, -r); ctx.lineTo(0, r); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2); ctx.fill();
  } else if (type === 'bleed') {                // капля крови
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.bezierCurveTo(r * 0.9, r * 0.1, r * 0.6, r, 0, r);
    ctx.bezierCurveTo(-r * 0.6, r, -r * 0.9, r * 0.1, 0, -r); ctx.fill();
  } else if (type === 'wither') {               // иссушение — двойной шеврон вниз
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, -r * 0.15); ctx.lineTo(0, r * 0.6); ctx.lineTo(r * 0.75, -r * 0.15);
    ctx.moveTo(-r * 0.75, -r * 0.75); ctx.lineTo(0, 0); ctx.lineTo(r * 0.75, -r * 0.75); ctx.stroke();
  } else if (type === 'fortify') {              // укрепление — щит с плюсом
    ctx.beginPath(); ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.82, -r * 0.5); ctx.lineTo(r * 0.82, r * 0.2);
    ctx.quadraticCurveTo(r * 0.82, r * 0.9, 0, r * 1.05);
    ctx.quadraticCurveTo(-r * 0.82, r * 0.9, -r * 0.82, r * 0.2);
    ctx.lineTo(-r * 0.82, -r * 0.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#12100a';
    ctx.fillRect(-r * 0.16, -r * 0.5, r * 0.32, r * 1.0); ctx.fillRect(-r * 0.5, -r * 0.16, r * 1.0, r * 0.32);
  } else if (type === 'expose') {               // уязвимость — треснувшая мишень (крест-прицел)
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.85, -r * 0.3); ctx.lineTo(r * 0.15, 0); ctx.lineTo(-r * 0.1, r * 0.85);
    ctx.moveTo(r * 0.15, 0); ctx.lineTo(r * 0.85, r * 0.25); ctx.stroke();
  } else if (type === 'immune') {               // иммунитет к контролю — сияющая звезда
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 6; i++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, -r * 0.42); ctx.lineTo(0, -r); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(0, 0, r * 0.4, 0, Math.PI * 2); ctx.fill();
  } else if (type === 'poison') {               // яд — капля с пузырьками (не путать с bleed)
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.bezierCurveTo(r * 0.9, r * 0.1, r * 0.6, r, 0, r);
    ctx.bezierCurveTo(-r * 0.6, r, -r * 0.9, r * 0.1, 0, -r); ctx.fill();
    ctx.fillStyle = '#12100a';
    ctx.beginPath(); ctx.arc(-r * 0.22, r * 0.34, r * 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.26, r * 0.1, r * 0.14, 0, Math.PI * 2); ctx.fill();
  } else if (type === 'silence') {              // немота — круг с перечёркиванием
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-r * 0.58, r * 0.58); ctx.lineTo(r * 0.58, -r * 0.58); ctx.stroke();
  } else if (type === 'blind') {                // ослепление — закрытый глаз
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(0, -r * 0.35, r * 0.95, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, r * 0.5); ctx.lineTo(-r * 0.95, r * 0.85);
    ctx.moveTo(0, r * 0.62); ctx.lineTo(0, r);
    ctx.moveTo(r * 0.72, r * 0.5); ctx.lineTo(r * 0.95, r * 0.85); ctx.stroke();
  } else if (type === 'haste') {                // ускорение — двойной шеврон вправо
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, -r * 0.7); ctx.lineTo(-r * 0.05, 0); ctx.lineTo(-r * 0.75, r * 0.7);
    ctx.moveTo(r * 0.1, -r * 0.7); ctx.lineTo(r * 0.8, 0); ctx.lineTo(r * 0.1, r * 0.7); ctx.stroke();
  } else if (type === 'evasion') {              // уклонение — дуга ухода со стрелкой
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(0, r * 0.15, r * 0.85, Math.PI * 1.15, Math.PI * 1.95); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(r * 0.28, -r * 0.95); ctx.lineTo(r * 0.88, -r * 0.55); ctx.lineTo(r * 0.2, -r * 0.25); ctx.closePath(); ctx.fill();
  } else if (type === 'thorns') {               // шипы — кольцо с наружными зубцами
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath(); ctx.moveTo(-r * 0.24, -r * 0.5); ctx.lineTo(0, -r * 1.05); ctx.lineTo(r * 0.24, -r * 0.5); ctx.closePath(); ctx.fill();
    }
  } else if (type === 'sleep') {                // сон — «Z» (раньше пустой квадрат)
    ctx.font = `900 ${Math.round(r * 1.6)}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('Z', 0, r * 0.08);
  } else if (type === 'mark') {                 // метка — прицел: весь отряд бьёт эту цель
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r, 0); ctx.lineTo(-r * 0.28, 0); ctx.moveTo(r * 0.28, 0); ctx.lineTo(r, 0);
    ctx.moveTo(0, -r); ctx.lineTo(0, -r * 0.28); ctx.moveTo(0, r * 0.28); ctx.lineTo(0, r); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawFloater(f) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, f.life);
  ctx.textAlign = 'center';
  if (f.frozen) { ctx.font = '30px serif'; ctx.fillText('❄️', f.x, f.y); ctx.restore(); return; }
  // Имя навыка у кастера (реплей): мелко и без «попа», чтобы не спорить с уроном.
  if (f.skillTag) {
    ctx.font = '800 30px Georgia, serif';
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.fillStyle = '#ffe7a8';
    ctx.strokeText(f.skillTag, f.x, f.y); ctx.fillText(f.skillTag, f.x, f.y);
    ctx.restore(); return;
  }
  let t, color, size;
  // Подписи реплея: контра/слабость/ответ и причина пропуска хода.
  const TAG_COLOR = { counter: '#ffb04a', weak: '#ff5a9a', riposte: '#9fe0ff' };
  const SKIP_COLOR = { stun: '#ffe14a', frozen: '#8fe3ff', delay: '#c77bff', skip: '#d8d2c0' };
  if (f.tag) { t = TXT[f.tag] || f.tag; color = TAG_COLOR[f.tag] || '#ffffff'; size = 36; }
  // Размеры кегля в мир-координатах сцены (1280×720). На телефоне сцена ужимается
  // ~0.3×, поэтому старые 24–46px читались как ~8–14px. Подняты ~1.7×, чтобы
  // урон/хил/ожог/супер были видны; супер и крит — самые крупные.
  else if (f.skipWhy) { t = TXT[f.skipWhy] || TXT.skip; color = SKIP_COLOR[f.skipWhy] || '#ffffff'; size = 40; }
  else if (f.dodge) { t = TXT.dodge; color = '#bfe3ff'; size = 42; }
  else if (f.immune) { t = TXT.immune; color = '#ffe9a8'; size = 38; }
  else if (f.dispel) { t = TXT.dispel; color = '#ff8ac0'; size = 38; }
  else if (f.stun) { t = TXT.stun; color = '#ffe14a'; size = 40; }
  else if (f.shield) { t = TXT.shield + ' ' + f.dmg; color = '#9fd8ff'; size = 40; }
  else if (f.counter) { t = TXT.counter + '!'; color = '#ffce6a'; size = 40; }
  else if (f.dbl) { t = '×2'; color = '#7fe0ff'; size = 40; }
  else if (f.heal) { t = '+' + f.dmg; color = '#57e08a'; size = 50; }
  else if (f.dot) { t = '-' + f.dmg; color = f.fire ? '#ff7a3c' : f.blood ? '#ff5a72' : f.poison ? '#8fd94a' : '#c77bff'; size = 46; }
  else if (f.thorns) { t = '⟲ -' + f.dmg; color = '#8fe0a0'; size = 42; }
  else if (f.block) { t = TXT.block + ' -' + f.dmg; color = '#93c5ff'; size = 46; }
  // weak/roleCtr — оттенок цифры под подпись «СЛАБОСТЬ»/«КОНТРА» (крит и
  // супер сохраняют свой цвет — они важнее).
  else { t = (f.super ? TXT.super + ' ' : '') + '-' + f.dmg; color = f.super ? '#ff5bd0' : f.crit ? '#ffdb4a' : f.weak ? '#ff5a9a' : f.roleCtr ? '#ffb04a' : '#ff7a7a'; size = f.super ? 82 : f.crit ? 68 : 52; }
  if (f.splash) { t = '↪ ' + t; size = Math.round(size * 0.72); }
  const age = 1 - f.life;                          // поп-масштаб при появлении
  const pop = age < 0.12 ? 1.5 - 0.5 * (age / 0.12) : 1;
  ctx.font = `900 ${size * pop}px Georgia, serif`;
  // Обводка по кеглю (была 4 единицы ≈ 1.3 CSS px на телефоне): мелкий
  // красный урон на песке и бежевые подписи на листве сливались с фоном.
  ctx.lineWidth = Math.max(5, size * pop * 0.16); ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,.9)';
  ctx.fillStyle = color;
  ctx.strokeText(t, f.x, f.y); ctx.fillText(t, f.x, f.y);
  ctx.restore();
}

// ---------- верхний HUD ----------
function teamHp(side) {
  const list = units.filter((u) => u.side === side);
  const cur = list.reduce((s, u) => s + Math.max(0, u.hp), 0);
  const max = list.reduce((s, u) => s + u.maxhp, 0);
  return cur / max;
}

function drawHUD() {
  // портреты + HP полосы команд (координаты канваса — всегда у верхнего края)
  drawTeamBar('left', 40, teamHp('left'));
  drawTeamBar('right', CW - 40, teamHp('right'));
  // раунд
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(20,12,8,.85)';
  roundRect(CW / 2 - 70, 20, 140, 46, 10); ctx.fill();
  ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#f0d9a0'; ctx.font = '700 15px Georgia, serif';
  ctx.fillText(TXT.round, CW / 2, 38);
  ctx.font = '900 22px Georgia, serif'; ctx.fillText(String(round), CW / 2, 60);
  ctx.restore();
  drawTeamCards('left', 40);
  drawTeamCards('right', CW - 40);
  drawTurnStrip();
}

// Карточки героев под полосой здоровья команды (2026-09-13, заказ владельца):
// те же карточки, что в сборнике алтаря (арт card.webp под маской редкости и
// рамка), HP — по нижней линии карточки, под ним — заряд ульты. Ярость дошла
// до цены ульты — карточка выделяется золотом и мягко горит: видно, у кого
// ульта уже готова. Монстрам (и пока арт грузится) — портрет в рамке.
function drawTeamCards(side, x) {
  const list = units.filter((u) => u.side === side).sort((a, b) => a.slot - b.slot);
  if (!list.length) return;
  const cw = 86, gap = 21, ch = cw * 5 / 3, top = 54;   // 3:5 — пропорция карточки сборника
  const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 1000 * 5);
  list.forEach((u, i) => {
    const cx = side === 'left' ? x + i * (cw + gap) : x - cw - i * (cw + gap);
    const alive = u.hp > 0;
    const ready = alive && u.rageCost > 0 && u.ragePts >= u.rageCost;
    if (u.cardSrc && !u.cardCanvas) prepCard(u);
    ctx.save();
    ctx.globalAlpha = alive ? 1 : 0.38;
    if (ready) { ctx.shadowColor = 'rgba(255,196,64,0.95)'; ctx.shadowBlur = 14 + 12 * pulse; }
    if (u.cardCanvas) {
      ctx.drawImage(u.cardCanvas, cx, top, cw, ch);
      ctx.shadowBlur = 0;
      if (ready) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.12 + 0.16 * pulse;
        ctx.drawImage(u.cardCanvas, cx, top, cw, ch);
        ctx.globalCompositeOperation = 'source-over';
      }
    } else {
      ctx.fillStyle = 'rgba(12,10,8,0.92)';
      roundRect(cx, top, cw, ch, 8); ctx.fill();
      ctx.shadowBlur = 0;
      const p = IMG[u.def.portrait];
      if (p) {
        ctx.save();
        roundRect(cx + 2, top + 2, cw - 4, ch - 4, 6); ctx.clip();
        const s = Math.max((cw - 4) / p.width, (ch - 4) / p.height);
        const pw = p.width * s, ph = p.height * s;
        ctx.drawImage(p, cx + cw / 2 - pw / 2, top + 2, pw, ph);   // верх — лицо
        ctx.restore();
      }
      ctx.lineWidth = 2;
      ctx.strokeStyle = side === 'left' ? 'rgba(91,208,127,0.85)' : 'rgba(229,112,110,0.85)';
      roundRect(cx, top, cw, ch, 8); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (ready) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = `rgba(255,214,90,${0.7 + 0.3 * pulse})`;
      roundRect(cx - 2, top - 2, cw + 4, ch + 4, 9); ctx.stroke();
    }
    // HP — по нижней линии карточки, под ним — заряд ульты
    const bh = 8, bx = cx + 3, bw = cw - 6, hpY = top + ch - bh / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillRect(bx - 1, hpY - 1, bw + 2, bh + 2);
    ctx.fillStyle = side === 'left' ? '#39d353' : '#e5484d';
    ctx.fillRect(bx, hpY, bw * Math.max(0, Math.min(1, u.hp / (u.maxhp || 1))), bh);
    if (u.rageCost > 0) {
      const rgY = hpY + bh + 2, rh = 5;
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.fillRect(bx - 1, rgY - 1, bw + 2, rh + 2);
      ctx.fillStyle = ready ? '#ffd24a' : '#e08c2a';
      ctx.fillRect(bx, rgY, bw * Math.max(0, Math.min(1, u.ragePts / u.rageCost)), rh);
    }
    ctx.restore();
  });
}

// Карточка сборника собирается один раз в свой канвас: арт «cover» со сдвигом
// 20% сверху (как .pic в ArenaHeroCard.css), маска редкости, рамка поверх.
// Грузится фоном и бой не держит: пока нет арта — рисуем портрет.
const CARD_W = 180, CARD_H = 300;
function loadCardImg(src) {
  return new Promise((res) => {
    if (!src) { res(null); return; }
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = src;
  });
}
function prepCard(u) {
  if (u._cardLoading || !u.cardSrc) return;
  u._cardLoading = true;
  const c = u.cardSrc;
  Promise.all([loadCardImg(c.card), loadCardImg(c.frame), loadCardImg(c.mask)]).then(([art, frame, mask]) => {
    if (!art || u.cardSrc !== c) return;
    const cv = document.createElement('canvas');
    cv.width = CARD_W; cv.height = CARD_H;
    const g = cv.getContext('2d');
    const s = Math.max(CARD_W / art.width, CARD_H / art.height);
    const dw = art.width * s, dh = art.height * s;
    g.drawImage(art, (CARD_W - dw) / 2, (CARD_H - dh) * 0.2, dw, dh);
    if (mask) {
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(mask, 0, 0, CARD_W, CARD_H);
      g.globalCompositeOperation = 'source-over';
    }
    if (frame) g.drawImage(frame, 0, 0, CARD_W, CARD_H);
    u.cardCanvas = cv;
  });
}

// лента очереди хода: текущий + ближайшие ходящие
function drawTurnStrip() {
  let seq = [];
  if (REPLAY.on) seq = replayTurnSeq(6);          // реплей: порядок из серверного лога
  else {
    if (!orderList.length) return;
    const start = Math.max(0, orderPos);
    for (let i = 0; i < orderList.length && seq.length < 6; i++) {
      const u = orderList[(start + i) % orderList.length];
      if (u.hp > 0) seq.push(u);
    }
  }
  if (!seq.length) return;
  const gap = 9, curD = 44, d = 34;
  const totalW = seq.reduce((w, _u, i) => w + (i === 0 ? curD : d) + gap, -gap);
  let x = CW / 2 - totalW / 2;
  const yTop = 74;
  seq.forEach((u, i) => {
    const dd = i === 0 ? curD : d;
    const cx = x + dd / 2, cy = yTop + dd / 2;
    const p = IMG[u.def.portrait];
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, dd / 2 + 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(12,10,8,0.9)'; ctx.fill();
    if (p) {
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, dd / 2, 0, Math.PI * 2); ctx.clip();
      const pw = dd * 1.25, ph = pw * p.height / p.width;
      ctx.drawImage(p, cx - pw / 2, cy - dd / 2, pw, ph);   // верх-выравнивание — видно лицо
      ctx.restore();
    }
    ctx.lineWidth = i === 0 ? 3 : 2;
    ctx.strokeStyle = i === 0 ? '#ffd24a' : (u.side === 'left' ? '#5bd07f' : '#e5706e');
    ctx.beginPath(); ctx.arc(cx, cy, dd / 2, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    x += dd + gap;
  });
}

function drawTeamBar(side, x, frac) {
  const dir = side === 'left' ? 1 : -1;
  ctx.save();
  ctx.textAlign = side === 'left' ? 'left' : 'right';
  const bw = 300, by = 30, bx = side === 'left' ? x : x - bw;
  ctx.fillStyle = 'rgba(0,0,0,.55)'; roundRect(bx, by, bw, 16, 4); ctx.fill();
  ctx.fillStyle = side === 'left' ? '#39d353' : '#e5484d';
  const w = bw * frac;
  roundRect(side === 'left' ? bx : bx + bw - w, by, w, 16, 4); ctx.fill();
  ctx.restore();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Итог боя (аудит 2026-09): раньше — 72 мировые единицы (на телефоне ~24 CSS px)
// на затемнении, поверх летели цифры добивания. Теперь размер в CSS px, лента
// через весь экран, появление с доводкой масштаба; цифры гаснут (см. draw).
function drawOutcome() {
  const k = Math.min(1, overT * 2.5);
  const pop = 0.72 + 0.28 * ease(k) + 0.05 * Math.sin(Math.min(1, overT * 2) * Math.PI);
  const cssK = Math.max(1, 1 / (cssPerUnit || 1));   // мировых единиц на CSS px
  const size = Math.max(72, 46 * cssK);
  const bandH = size * 1.9;
  const cy = CH * 0.42;
  const col = winner === 'draw' ? '#e3dcc8' : (winner === 'left' ? '#ffd24a' : '#ff5a5f');
  ctx.save();
  ctx.globalAlpha = Math.min(0.62, overT);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, CW, CH);
  ctx.globalAlpha = k;
  // лента: тёмная середина, края в прозрачность, золотые (красные) нити
  const g = ctx.createLinearGradient(0, 0, CW, 0);
  g.addColorStop(0, 'rgba(8,6,4,0)'); g.addColorStop(0.18, 'rgba(8,6,4,0.88)');
  g.addColorStop(0.82, 'rgba(8,6,4,0.88)'); g.addColorStop(1, 'rgba(8,6,4,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, cy - bandH / 2, CW, bandH);
  ctx.fillStyle = col;
  const line = Math.max(2, 2 * cssK);
  ctx.globalAlpha = k * 0.85;
  ctx.fillRect(CW * 0.12, cy - bandH / 2, CW * 0.76, line);
  ctx.fillRect(CW * 0.12, cy + bandH / 2 - line, CW * 0.76, line);
  ctx.globalAlpha = k;
  ctx.translate(CW / 2, cy);
  ctx.scale(pop, pop);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(size)}px Georgia, serif`;
  // Ничья — своё состояние: раньше она рисовалась как победа/поражение по
  // случайному «кто жив», а панель AoB под ней писала «Ничья».
  const text = winner === 'draw' ? TXT.draw : (winner === 'left' ? TXT.victory : TXT.defeat);
  ctx.lineWidth = Math.max(4, 5 * cssK); ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineJoin = 'round';
  ctx.strokeText(text, 0, 0);
  ctx.shadowColor = col; ctx.shadowBlur = size * 0.35;
  ctx.fillStyle = col;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

// ---------- главный цикл ----------
// Фиксированный шаг + аккумулятор (кадры — requestAnimationFrame, см. frame):
// в скрытой вкладке бой стоит и ждёт игрока. speed заводим через аккумулятор.
const STEP = 1 / 60;

function stepSim(dt) {
  // Встроенный движок играет только серверный реплей — своего боя не ведёт.
  if (EMBEDDED && !REPLAY.on) return;
  // очередь: запускаем следующего только когда предыдущий отработал
  if (!over) {
    if (REPLAY.on) {
      // РЕПЛЕЙ: актор/цель/урон берём из серверного лога (детерминизм)
      if (!actor) {
        if (turnGap > 0) turnGap -= dt;
        else {
          let turn = null, at = null;
          while (REPLAY.ti < REPLAY.turns.length) {
            const tn = REPLAY.turns[REPLAY.ti]; REPLAY.ti++;
            const a = REPLAY.idMap[tn.attackerId];
            if (a && a.hp > 0) { turn = tn; at = a; break; }
          }
          if (turn && at) {
            REPLAY.curTi = REPLAY.ti - 1;          // лента очереди — от этого хода
            // Счётчик раундов в реплее берём из серверного лога: раньше round
            // выставлялся только в restart(), поэтому в бою вечно висел «ROUND 1».
            if (turn.round > 0) round = turn.round;
            // Истёкшие статусы — по серверному раунду хода; контроль актора
            // снимаем, только если ход настоящий (не такт и не реакция).
            if (turn.round > 0) replayExpireStatuses(turn.round, (!turn.beat && REPLAY_ACTIVE.has(turn.actionType)) ? at : null);
            if (turn.beat) {
              // Пропуск/тик — короткий такт без замаха на своём юните.
              playReplayBeat(turn);
              turnGap = turn.beat === 'skip' ? 0.45 : 0.3;
            } else {
              const isSuper = turn.actionType === 'ultimate' || (turn.events || []).some((e) => e.actionType === 'ultimate');
              // skillName берём и с самого хода, и с его событий: у составных
              // ходов (несколько целей) имя лежит на первом событии.
              const skillName = turn.skillName || (turn.events || []).map((e) => e.skillName).find(Boolean);
              const skillNameKey = (turn.events || []).map((e) => e.skillNameKey).find(Boolean);
              const ab = pickReplayAbility(at, isSuper, turn.actionType, skillName, skillNameKey);
              // Имя навыка у кастера на КАЖДОМ навыке, не только на ульте: иначе
              // игрок не понимал, чем именно герой сейчас ударил/подлечил.
              // У ульты остаётся свой большой баннер (startAttack).
              const lbl = replaySkillLabel(turn);
              at._rSkillKeyed = lbl.keyed;
              if (lbl.name && !isSuper) floaters.push({ x: at.hx, y: at.hy - BODY_ON * 1.25, vy: -26, life: 1.2, skillTag: lbl.name });
              at._rEvents = turn.events;
              startAttack(at, ab);
              actor = at;
            }
          } else if (REPLAY.ti >= REPLAY.turns.length) {
            // Ничья с сервера — своё состояние, а не «кто жив».
            over = true; winner = REPLAY.winner === 'A' ? 'left' : (REPLAY.winner === 'B' ? 'right' : (REPLAY.winner === 'draw' ? 'draw' : (alive('left').length ? 'left' : 'right')));
            if (winner === 'left') SFX.win(); else if (winner === 'right') SFX.lose();
            try { window.parent && window.parent !== window && window.parent.postMessage({ type: 'ba:battleEnded', winner, side: winner === 'left' ? 'A' : (winner === 'right' ? 'B' : 'draw'), round, nonce: activeReplayNonce }, '*'); } catch (_) {}
          }
        }
      } else if (actor.hp <= 0 || replayTurnDone(actor)) { actor = null; turnGap = 0.18; }
    } else if (!actor) {
      if (turnGap > 0) turnGap -= dt;
      else {
        actor = advanceTurn();
        if (actor) {
          const fr = actor.status.find((s) => s.type === 'frozen' || s.type === 'stun');
          if (fr) { // заморожен/оглушён — пропускает ход
            const ult = ultOf(actor);
            if (ult && abilityReady(actor, ult)) actor.cd[ult.id] = round;   // срывает готовую ульту (откат КД)
            fr.n -= 1; if (fr.n <= 0) { actor.status = actor.status.filter((s) => s !== fr); addStatus(actor, 'immune', 2); }   // очнулся — краткий иммунитет к контролю (анти перма-лок)
            floaters.push({ x: actor.x, y: actor.y - BODY_ON * 1.0, vy: -40, life: 1, frozen: fr.type === 'frozen', stun: fr.type === 'stun' });
            actor = null; turnGap = 0.35;
          } else {
            const ab = chooseAbility(actor);       // выбор способности (ульта -> активка -> базовая)
            if (ab) actor.cd[ab.id] = round;       // ставим на КД
            startAttack(actor, ab);
          }
        }
      }
    } else if (actor.st === 'idle' || actor.hp <= 0) {
      actor = null; turnGap = 0.5;
    }
  }
  for (const u of units) updateUnit(u, dt);
  for (const f of floaters) { f.y += f.vy * dt; f.vy += 40 * dt; f.life -= dt * 0.9; }
  for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].life <= 0) floaters.splice(i, 1);
  updateProjectiles(dt);
  updateCharges(dt);
  updateShards(dt);
  updateSlashes(dt);
  updateStorms(dt);
  updateDeaths(dt);
  updateWaves(dt);
  updateSuperNovae(dt);
  updateAuras(dt);
  updateHoly(dt);
  updateFireWhirls(dt);
  updateWaterVortices(dt);
  updateHeals(dt);
  updateSoulGates(dt);
  updateMeteors(dt);
  updateLavas(dt);
  updateImpacts(dt);
  if (banner) { banner.t += dt; if (banner.t >= banner.dur) banner = null; }
  superFlash = Math.max(0, superFlash - dt * 1.4);
  shake = Math.max(0, shake - dt * 40);
  // Локальный исход — только для своей симуляции. В реплее итог (включая
  // ничью) приходит с сервера и ставится выше, когда лог доигран; без этой
  // проверки последний удар завершал реплей раньше, «победителем» по живым,
  // и начислял золото/квесты арены в localStorage за чужой, серверный бой.
  // Локальный итог (свой город арены). Во встроенном режиме итог — только из
  // реплея: иначе пустой/фоновый бой слал хосту чужой ba:battleEnded.
  if (!over && !REPLAY.on && !EMBEDDED && (!alive('left').length || !alive('right').length)) {
    over = true; winner = alive('left').length ? 'left' : 'right';
    if (winner === 'left') { SFX.win(); WINS++; questProgress('wins', 1); } else SFX.lose();
    questProgress('battles', 1);
    awardGold(winner === 'left' ? 150 : 40);
    // мост AoB: сообщить родителю об окончании боя (для onDone/наград)
    try { window.parent && window.parent !== window && window.parent.postMessage({ type: 'ba:battleEnded', winner, side: winner === 'left' ? 'A' : 'B', round }, '*'); } catch (_) {}
  }
}

let last = performance.now();
let acc = 0;
// Темп реплея (аудит 2026-09): на ×1 раунд 3×3 шёл ~7.8 с, бой PvP (медиана
// 17 раундов) — 1.5–2 минуты, а сессия в Telegram — пара минут. Реплей идёт
// быстрее базово и разгоняется, когда бой затягивается. Исход не меняется —
// всё решает лог, это только скорость показа. Свой бой арены — как был.
function replayTempo() {
  if (!REPLAY.on) return 1;
  return round >= 10 ? 2.0 : round >= 6 ? 1.75 : 1.5;
}
// Ход в реплее окончен, когда удар отыгран (а не когда герой вернулся на
// место) и его снаряды с событиями лога долетели: следующий начинает, пока этот
// отходит. Раньше ждали полного возврата — +0.28 с и пауза 0.35 с на каждом
// ходу. Снаряды ждём, чтобы HP из лога ложился по порядку, без откатов полоски.
function replayTurnDone(u) {
  if (u.st === 'approach' || u.st === 'attack' || u._rEvents) return false;
  return !projectiles.some((p) => p.attacker === u && p.replayEvents);
}
function loop() {
  const now = performance.now();
  let dt = (now - last) / 1000; last = now;
  if (dt > 1) dt = 1;               // не «прокручиваем» больше 1с за тик
  updateCinematic(dt);              // камера/слоу-мо (реальное время)
  updateMotes(dt);
  if (hitStop > 0) { hitStop -= dt; draw(); return; }   // микро-стоп кадра
  if (!over) {
    acc += dt * speed * timeScale * replayTempo();
    if (acc > STEP * 6) acc = STEP * 6;   // не копим больше 6 шагов за тик — без лагов
    while (acc >= STEP) { stepSim(STEP); acc -= STEP; }
  } else { overT += dt; }
  draw();
}

// Цикл на requestAnimationFrame с паузой (аудит 2026-09). Раньше setInterval(loop,
// 16) рисовал 60 кадров в секунду всю сессию: встроенный движок живёт скрытым
// (opacity 0) и в городе, в одном потоке с React — город тормозил, телефон
// грелся. rAF сам встаёт в свёрнутом Telegram, а хост шлёт ba:pause/ba:resume,
// когда прячет и показывает бой. Встроенный движок спит до первого реплея.
let loopPaused = EMBEDDED;
let loopStarted = false;
let rafId = 0;
function frame() {
  rafId = 0;
  if (loopPaused) return;
  loop();
  rafId = requestAnimationFrame(frame);
}
function startLoop() {
  loopStarted = true;
  last = performance.now();
  if (!loopPaused && !rafId) rafId = requestAnimationFrame(frame);
}
function resumeLoop() {
  loopPaused = false;
  try { if (actx && actx.state === 'suspended') actx.resume(); } catch (_) {}
  if (loopStarted && !rafId) { last = performance.now(); rafId = requestAnimationFrame(frame); }
}
function pauseLoop() {
  loopPaused = true;
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  try { if (actx && actx.state === 'running') actx.suspend(); } catch (_) {}
}
// Вибрация на крит/ульту/гибель. Во встроенном бою SDK Telegram у родителя —
// шлём ему ba:haptic; на отдельной странице арены — напрямую. Не чаще раза в
// 90 мс и не во время пропуска (докрутка боя в один кадр).
let inSkip = false;
let lastHapticAt = 0;
function haptic(style) {
  if (inSkip) return;
  const now = performance.now();
  if (now - lastHapticAt < 90) return;
  lastHapticAt = now;
  if (EMBEDDED) {
    try { window.parent && window.parent !== window && window.parent.postMessage({ type: 'ba:haptic', style, nonce: activeReplayNonce }, '*'); } catch (_) {}
  } else {
    try { TG && TG.HapticFeedback && TG.HapticFeedback.impactOccurred(style); } catch (_) {}
  }
}

// Хост сдался ждать первый кадр (сеть) и показал итог — этот реплей не играем.
function abortReplay(nonce) {
  if (nonce && activeReplayNonce && nonce !== activeReplayNonce) return;
  activeReplayKey = null; activeReplayNonce = null; replayLoading = false;
  pauseLoop();
}

// ---------- управление ----------
function setSpeed(s) { speed = Math.max(1, Math.min(3, +s || 1)); }
// Пропуск боя (мост AoB): докручиваем симуляцию до конца без отрисовки и звука.
// Реплей детерминирован, поэтому итог тот же; ba:battleEnded родителю уйдёт из
// stepSim как обычно. Звук итога проигрываем уже после прокрутки.
function skipBattle() {
  if (over) return;
  const wasMuted = muted; muted = true; inSkip = true;
  cineDur = 0; timeScale = 1; hitStop = 0;
  try {
    for (let i = 0; i < 60 * 900 && !over; i++) stepSim(STEP);   // потолок — 15 минут боя
  } finally { inSkip = false; }
  muted = wasMuted; acc = 0; hitStop = 0; cineDur = 0; timeScale = 1;
  cam.x = camTarget.x = W / 2; cam.y = camTarget.y = H / 2; cam.zoom = camTarget.zoom = 1;
  if (over && !muted) { if (winner === 'left') SFX.win(); else if (winner === 'right') SFX.lose(); }
}
function restart() { REPLAY.on = false; REPLAY.ti = 0; over = false; winner = null; overT = 0; round = 1; floaters.length = 0; impacts.length = 0; projectiles.length = 0; shards.length = 0; slashes.length = 0; waves.length = 0; heals.length = 0; meteors.length = 0; lavas.length = 0; charges.length = 0; deaths.length = 0; storms.length = 0; superNovae.length = 0; auras.length = 0; holy.length = 0; firewhirls.length = 0; watervortices.length = 0; soulgates.length = 0; atkRot.left = 0; atkRot.right = 0; banner = null; superFlash = 0;
  cineDur = 0; hitStop = 0; timeScale = 1;
  cam.x = W / 2; cam.y = H / 2; cam.zoom = 1; camTarget.x = W / 2; camTarget.y = H / 2; camTarget.zoom = 1;
  buildUnits(); }

// ---------- экран «Герои»: ростер + расстановка ----------
let selSlot = { side: 'left', idx: 0 };
const VIEW_MAP = { home: 'homeView', battle: 'battleView', heroes: 'heroesView', summon: 'summonView', shop: 'shopView', events: 'eventsView', rating: 'ratingView', market: 'marketView' };
function showView(which) {
  const el = document.getElementById(VIEW_MAP[which] || 'homeView');
  if (!el) return;
  document.querySelectorAll('#views .view').forEach((v) => v.classList.remove('on'));
  el.classList.add('on');
  const cm = document.getElementById('cityMap');
  if (cm) cm.style.display = which === 'home' ? '' : 'none';
  closeBldPanel();
  const isBattle = which === 'battle';
  const tb = document.getElementById('topbar');
  const rb = document.getElementById('resbar');
  const bn = document.getElementById('bottomnav');
  if (tb) tb.style.display = isBattle ? 'none' : '';
  if (rb) rb.style.display = isBattle ? 'none' : '';
  if (bn) bn.style.display = isBattle ? 'none' : '';
  // battle fullscreen handled by CSS
  const navKey = isBattle ? 'home' : which;
  document.querySelectorAll('#bottomnav .nav').forEach((n) => n.classList.toggle('on', n.dataset.view === navKey));
  updateTopbar();
  if (which === 'home') renderHome();
  if (which === 'heroes') { renderHeroes(); updateGold(); }
  if (which === 'rating') loadLeaderboard();
}
function updateTopbar() {
  const g = document.getElementById('curGold'); if (g) g.textContent = fmtNum(GOLD);
  const gm = document.getElementById('curGems'); if (gm) gm.textContent = fmtNum(GEMS);
  const en = document.getElementById('curEnergy'); if (en) en.textContent = ENERGY + '/' + ENERGY_MAX;
  const rw = document.getElementById('resWood'); if (rw) rw.textContent = fmtNum(RESOURCES.wood);
  const rs = document.getElementById('resStone'); if (rs) rs.textContent = fmtNum(RESOURCES.stone);
  const ri = document.getElementById('resIron'); if (ri) ri.textContent = fmtNum(RESOURCES.iron);
  const rc = document.getElementById('resSummonCards'); if (rc) rc.textContent = RESOURCES.summonCards;
}
// ── Карта города (главный экран) ──
const BUILDING_DEFS = {
  castle:   { emoji:'🏰', name:'Castle',           maxLvl:20, cost:{gold:500,stone:200},    desc:'City center. Boosts all stats.' },
  academy:  { emoji:'🔭', name:'Academy',        maxLvl:15, cost:{gold:300,wood:150},     desc:'Increases hero XP from battles.' },
  arena:    { emoji:'⚔️', name:'Arena',           maxLvl:15, cost:{gold:400,iron:100},     desc:'Increases victory rewards.' },
  barracks: { emoji:'🛡',  name:'Barracks',         maxLvl:15, cost:{gold:300,wood:200},     desc:'Boosts troop ATK and HP.' },
  altar:    { emoji:'✨', name:'Hero Altar',   maxLvl:15, cost:{gold:400,stone:150},    desc:'Improves rare summon rates.' },
  training: { emoji:'🏋', name:'Training Ground',         maxLvl:10, cost:{gold:250,wood:100},     desc:'Speeds up hero training.' },
  shop:     { emoji:'🛒', name:'Market',           maxLvl:10, cost:{gold:300,stone:100},    desc:'Better prices and selection.' },
  goldmine: { emoji:'🪙', name:'Gold Mine',     mapName:'🪙', maxLvl:15, cost:{gold:200,wood:200},     desc:'Produces gold.', res:'gold' },
  sawmill:  { emoji:'🪵', name:'Sawmill', mapName:'🪵', maxLvl:15, cost:{gold:200,stone:100},    desc:'Produces wood.', res:'wood' },
  forge:    { emoji:'⛏',  name:'Forge',   mapName:'⛏',  maxLvl:15, cost:{gold:250,wood:150},     desc:'Produces iron.', res:'iron' },
  quarry:   { emoji:'🪨', name:'Quarry',     mapName:'🪨', maxLvl:15, cost:{gold:200,iron:100},     desc:'Produces stone.', res:'stone' },
  gate:     { emoji:'🏛',  name:'Gates',           maxLvl:10, cost:{gold:400,stone:200,iron:100}, desc:'City defense. Defense bonus.' },
};

const CITY_BUILDINGS = [
  { id:'castle',   px:50,   py:22.8, pw:14.6, ph:9.8, action:null },
  { id:'academy',  px:20.3, py:22.1, pw:9.8,  ph:6.5, action:'events' },
  { id:'arena',    px:77.1, py:21.8, pw:10.7, ph:7.2, action:'battle' },
  { id:'barracks', px:21.5, py:36.1, pw:9.8,  ph:6.8, action:'heroes' },
  { id:'altar',    px:75.7, py:32.9, pw:11.7, ph:7.2, action:'summon' },
  { id:'training', px:21.5, py:47.9, pw:9.8,  ph:6.5, action:'heroes' },
  { id:'shop',     px:67.4, py:43.3, pw:10.7, ph:5.9, action:'shop' },
  { id:'goldmine', px:33.2, py:59.6, pw:7.8,  ph:5.2, action:'collect', res:'gold' },
  { id:'sawmill',  px:43.5, py:59.6, pw:7.8,  ph:5.2, action:'collect', res:'wood' },
  { id:'forge',    px:54.2, py:59.6, pw:7.8,  ph:5.2, action:'collect', res:'iron' },
  { id:'quarry',   px:64.9, py:59.6, pw:7.8,  ph:5.2, action:'collect', res:'stone' },
  { id:'gate',     px:49.8, py:87.2, pw:11.7, ph:6.5, action:'rating' },
];

// ── Уровни зданий ──
let BUILDING_LEVELS = {};
function bldLevel(id) { return BUILDING_LEVELS[id] || 1; }
function bldUpgradeCost(id) {
  const def = BUILDING_DEFS[id]; if (!def) return {};
  const lvl = bldLevel(id);
  const costs = {};
  for (const [res, base] of Object.entries(def.cost)) costs[res] = Math.round(base * (1 + (lvl - 1) * 0.6));
  return costs;
}
function canAffordBld(id) {
  const costs = bldUpgradeCost(id);
  for (const [res, amt] of Object.entries(costs)) {
    if ((RESOURCES[res] || 0) < amt) return false;
  }
  return true;
}
function upgradeBld(id) {
  const def = BUILDING_DEFS[id]; if (!def) return;
  const lvl = bldLevel(id);
  if (lvl >= def.maxLvl) return;
  if (!canAffordBld(id)) return;
  const costs = bldUpgradeCost(id);
  for (const [res, amt] of Object.entries(costs)) RESOURCES[res] -= amt;
  BUILDING_LEVELS[id] = lvl + 1;
  if (def.res) PASSIVE_INCOME[def.res] = 300 + (bldLevel(id) - 1) * 60;
  syncGoldGems();
  saveProgress();
  updateTopbar();
  initCityMap();
  openBuildingPanel(id);
}

let cityMapInited = false;
const cityDrag = { active: false, sx: 0, sy: 0, ox: 0, oy: 0, moved: false };
let cityOffset = { x: 0, y: 0 };
let cityCanvasSize = { w: 0, h: 0 };
const CITY_BG_W = 2048, CITY_BG_H = 3072;

function citySizeCanvas() {
  const vp = document.getElementById('cityMap');
  const cv = document.getElementById('cityCanvas');
  if (!vp || !cv) return;
  const scale = Math.max(vp.clientWidth / CITY_BG_W, vp.clientHeight / CITY_BG_H) * 1.7;
  cityCanvasSize = { w: Math.round(CITY_BG_W * scale), h: Math.round(CITY_BG_H * scale) };
  cv.style.width = cityCanvasSize.w + 'px';
  cv.style.height = cityCanvasSize.h + 'px';
  cityOffset = cityClamp(cityOffset.x, cityOffset.y);
  cv.style.transform = `translate(${cityOffset.x}px, ${cityOffset.y}px)`;
}

function cityClamp(nx, ny) {
  const vp = document.getElementById('cityMap');
  if (!vp || !cityCanvasSize.w) return { x: 0, y: 0 };
  const vpW = vp.clientWidth, vpH = vp.clientHeight;
  const maxX = Math.max(0, cityCanvasSize.w - vpW);
  const maxY = Math.max(0, cityCanvasSize.h - vpH);
  return { x: Math.min(0, Math.max(-maxX, nx)), y: Math.min(0, Math.max(-maxY, ny)) };
}

function initCityMap() {
  const vp = document.getElementById('cityMap');
  const cv = document.getElementById('cityCanvas');
  if (!vp || !cv) return;

  citySizeCanvas();

  const bldContainer = document.getElementById('cityBuildings');
  if (bldContainer) {
    bldContainer.innerHTML = '';
    for (const b of CITY_BUILDINGS) {
      const def = BUILDING_DEFS[b.id]; if (!def) continue;
      const lvl = bldLevel(b.id);
      const label = def.mapName || def.name;
      const btn = document.createElement('button');
      btn.className = 'city-bld';
      btn.style.left = b.px + '%';
      btn.style.top = b.py + '%';
      btn.style.width = b.pw + '%';
      btn.style.height = b.ph + '%';
      btn.style.zIndex = Math.round(b.py * 10);
      btn.innerHTML =
        `<span class="city-bld__label">${label} <em>Lv.${lvl}</em></span>`;
      btn.addEventListener('click', (e) => {
        if (cityDrag.moved) return;
        e.stopPropagation();
        handleBuildingClick(b);
      });
      bldContainer.appendChild(btn);
    }
  }

  if (!cityMapInited) {
    const ox = -(cityCanvasSize.w - vp.clientWidth) / 2;
    const oy = -(cityCanvasSize.h - vp.clientHeight) / 2;
    cityOffset = cityClamp(ox, oy);
    cv.style.transform = `translate(${cityOffset.x}px, ${cityOffset.y}px)`;
  }

  if (!cityMapInited) {
    vp.addEventListener('pointerdown', (e) => {
      cityDrag.active = true;
      cityDrag.moved = false;
      cityDrag.sx = e.clientX;
      cityDrag.sy = e.clientY;
      cityDrag.ox = cityOffset.x;
      cityDrag.oy = cityOffset.y;
      cv.classList.add('city-map__canvas--drag');
    });
    vp.addEventListener('pointermove', (e) => {
      if (!cityDrag.active) return;
      const dx = e.clientX - cityDrag.sx;
      const dy = e.clientY - cityDrag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 6) cityDrag.moved = true;
      if (cityDrag.moved) {
        cityOffset = cityClamp(cityDrag.ox + dx, cityDrag.oy + dy);
        cv.style.transform = `translate(${cityOffset.x}px, ${cityOffset.y}px)`;
      }
    });
    const endDrag = () => {
      cityDrag.active = false;
      cv.classList.remove('city-map__canvas--drag');
      setTimeout(() => { cityDrag.moved = false; }, 0);
    };
    vp.addEventListener('pointerup', endDrag);
    vp.addEventListener('pointercancel', endDrag);
    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      cityOffset = cityClamp(cityOffset.x - e.deltaX, cityOffset.y - e.deltaY);
      cv.style.transform = `translate(${cityOffset.x}px, ${cityOffset.y}px)`;
    }, { passive: false });
    window.addEventListener('resize', () => {
      citySizeCanvas();
    });
    cityMapInited = true;
  }
}

function openBuildingPanel(bldId) {
  const def = BUILDING_DEFS[bldId]; if (!def) return;
  const panel = document.getElementById('bldPanel'); if (!panel) return;
  const lvl = bldLevel(bldId);

  document.getElementById('bldEmoji').textContent = def.emoji;
  document.getElementById('bldName').textContent = def.name;
  document.getElementById('bldLvl').textContent = 'Level ' + lvl + ' / ' + def.maxLvl;
  document.getElementById('bldDesc').textContent = def.desc;

  const statsEl = document.getElementById('bldStats');
  let statsHtml = '';
  if (def.res) {
    const income = 300 + (lvl - 1) * 60;
    const next = lvl < def.maxLvl ? 300 + lvl * 60 : income;
    statsHtml += `<div class="bld-panel__row"><span class="bld-panel__row-label">Income per hour</span><span class="bld-panel__row-val">${income}${lvl < def.maxLvl ? '<span class="up">→ ' + next + '</span>' : ''}</span></div>`;
  }
  statsHtml += `<div class="bld-panel__row"><span class="bld-panel__row-label">Bonus</span><span class="bld-panel__row-val">+${Math.round((lvl - 1) * 5)}%${lvl < def.maxLvl ? '<span class="up">→ +' + Math.round(lvl * 5) + '%</span>' : ''}</span></div>`;
  statsEl.innerHTML = statsHtml;

  const area = document.getElementById('bldUpgradeArea');
  if (lvl >= def.maxLvl) {
    area.innerHTML = '<div class="bld-panel__maxed">Max level</div>';
  } else {
    const costs = bldUpgradeCost(bldId);
    const RES_ICON = { gold: '🪙', gems: '💎', wood: '🪵', stone: '🪨', iron: '⛏' };
    let costHtml = '<div class="bld-panel__cost">';
    let canAfford = true;
    for (const [res, amt] of Object.entries(costs)) {
      const have = RESOURCES[res] || 0;
      const lack = have < amt;
      if (lack) canAfford = false;
      costHtml += `<span${lack ? ' class="lack"' : ''}>${RES_ICON[res] || res} ${fmtNum(amt)}</span>`;
    }
    costHtml += '</div>';
    area.innerHTML = costHtml + `<button class="bld-panel__upgrade" id="bldUpBtn"${canAfford ? '' : ' disabled'}>Upgrade to Lv.${lvl + 1}</button>`;
    const upBtn = document.getElementById('bldUpBtn');
    if (upBtn) upBtn.onclick = () => upgradeBld(bldId);
  }

  const bld = CITY_BUILDINGS.find(b => b.id === bldId);
  if (bld && bld.action && bld.action !== 'collect' && VIEW_MAP[bld.action]) {
    const navNames = { battle:'Go to Arena', heroes:'Go to Heroes', summon:'Go to Summon', shop:'Go to Shop', events:'Go to Quests', rating:'Go to Leaderboard' };
    area.innerHTML += `<button class="bld-panel__nav" onclick="closeBldPanel();showView('${bld.action}')">${navNames[bld.action] || 'Open'}</button>`;
  }

  panel.hidden = false;
}

function closeBldPanel() {
  const panel = document.getElementById('bldPanel');
  if (panel) panel.hidden = true;
}

function handleBuildingClick(b) {
  openBuildingPanel(b.id);
}

function renderHome() {
  initCityMap();
}
function renderSquadPanel() {}
function renderLoginStrip() {}
function placeHero(id) {
  for (const s of ['left', 'right']) TEAM[s] = TEAM[s].map((x) => (x === id ? null : x));
  TEAM[selSlot.side][selSlot.idx] = id;
  const arr = TEAM[selSlot.side];
  const ni = arr.findIndex((x, ix) => ix > selSlot.idx && !x);
  if (ni >= 0) selSlot = { side: selSlot.side, idx: ni };
  renderHeroes();
}
// человекочитаемое описание способности (для тултипа)
const TARGET_NAME = {
  one: 'vs enemy', lowest: 'vs weakest enemy', two: 'vs two weakest', all: 'vs all enemies',
  self: 'on self', allyLow: 'weakest ally', allyTwo: 'two weakest allies', allyAll: 'whole team',
};
const STATUS_NAME = {
  burn: 'burn', curse: 'curse', slow: 'slow', frozen: 'freeze', stun: 'stun',
  bleed: 'bleed', wither: 'wither', shield: 'shield', buff: 'attack buff', regen: 'regen',
  vamp: 'vampirism', rage: 'rage', taunt: 'taunt', fortify: 'fortify', expose: 'expose', immune: 'control immunity',
  evasion: 'evasion', haste: 'haste', poison: 'poison', silence: 'silence', blind: 'blind', thorns: 'thorns',
};
// что делает статус (для тап-тултипа в бою)
const STATUS_DESC = {
  burn: 'loses 3.5% HP each round', bleed: 'loses 3% HP each round', curse: 'loses 2% HP each round',
  wither: 'receives 60% less healing', slow: 'deals 30% less damage',
  frozen: 'skips turn', stun: 'skips turn', rage: 'deals 40% more damage',
  buff: 'deals 35% more damage', regen: 'restores 3% HP each round',
  shield: 'absorbs part of damage', fortify: 'takes less damage', expose: 'takes more damage',
  taunt: 'draws enemy attacks to self', vamp: 'heals from damage dealt',
  immune: 'cannot be stunned or frozen',
  evasion: 'dodges some attacks', haste: 'acts more often', poison: 'loses HP each round',
  silence: 'cannot use skills', blind: 'misses some attacks', thorns: 'reflects part of damage',
};
// Какой бейдж статуса под точкой экрана (clientX/clientY окна движка) — для
// клика по канвасу и для тапа, который присылает хост (ba:tap): во встроенном
// бою сам движок касаний не получает (слой приложения лежит поверх).
function statusHitAt(clientX, clientY) {
  if (!statusHits.length) return null;
  const r = cvs.getBoundingClientRect();
  if (!(r.width > 0) || !(r.height > 0)) return null;
  const canvasX = (clientX - r.left) * (CW / r.width) - offX;    // экран → окно в мировых единицах
  const canvasY = (clientY - r.top) * (CH / r.height) - offY;
  const wx = viewX + (canvasX - viewSX - W / 2) / viewZoom;
  const wy = viewY + (canvasY - viewSY - H / 2) / viewZoom;
  const pad = 10;
  return statusHits.find((h) => wx >= h.x - pad && wx <= h.x + h.w + pad && wy >= h.y - pad && wy <= h.y + h.h + pad) || null;
}
function statusTipText(h) {
  const name = STATUS_NAME[h.type] || h.type;
  let desc = STATUS_DESC[h.type] || '';
  if (h.type === 'fortify' && h.amt) desc = 'takes ' + Math.round(h.amt * 100) + '% less damage';
  if (h.type === 'expose' && h.amt) desc = 'takes ' + Math.round(h.amt * 100) + '% more damage';
  const dur = (h.type === 'frozen' || h.type === 'stun') ? '' : (h.n ? ' · ' + h.n + ' rnd left' : '');
  return name.toUpperCase() + (desc ? ' — ' + desc : '') + dur;
}
function abilityDesc(a) {
  if (!a) return '';
  const parts = [];
  parts.push(TARGET_NAME[a.target] || 'vs enemy');
  if (a.mult > 0) parts.push('damage ' + Math.round(a.mult * 100) + '%');
  if (a.revive) parts.push('revives fallen ally with ' + Math.round(a.revive * 100) + '% HP');
  if (a.heal) parts.push('heals ' + Math.round(a.heal * 100) + '% HP');
  if (a.shield) parts.push('shield ' + Math.round(a.shield * 100) + '% HP');
  if (a.cleanse) parts.push('removes debuffs');
  if (a.execute) parts.push('executes target below ' + Math.round(a.execute * 100) + '% HP (×2.4)');
  if (a.onHit && a.onHit.length) {
    const fx = a.onHit.map((e) => {
      let n = STATUS_NAME[e.st] || e.st;
      if (e.st === 'fortify' && e.amt) n += ' -' + Math.round(e.amt * 100) + '% dmg';
      if (e.st === 'expose' && e.amt) n += ' +' + Math.round(e.amt * 100) + '% dmg';
      if (e.self) n += ' self';
      if (e.chance) n += ' (' + Math.round(e.chance * 100) + '%)';
      return n;
    });
    parts.push(fx.join(', '));
  }
  parts.push('CD ' + a.cd);
  return parts.join(' · ');
}
function tipAttr(s) { return String(s).replace(/"/g, '″'); }
let tipEl = null;
function tipEsc(s) { return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }
function showTip(text, x, y, title) {
  if (!tipEl) { tipEl = document.createElement('div'); tipEl.id = 'tip'; document.body.appendChild(tipEl); }
  if (title) tipEl.innerHTML = '<b style="color:#ffe6a8;display:block;margin-bottom:3px;font-size:13px">' + tipEsc(title) + '</b>' + tipEsc(text);
  else tipEl.textContent = text;
  tipEl.style.display = 'block';
  const w = tipEl.offsetWidth, vw = window.innerWidth;
  tipEl.style.left = Math.min(x + 14, vw - w - 10) + 'px';
  tipEl.style.top = (y + 16) + 'px';
}
function hideTip() { if (tipEl) tipEl.style.display = 'none'; }

// залитая звезда-иконка (градиент + тёмный контур) — как на карточках-референсах
const STAR_SVG = '<svg viewBox="0 0 24 24"><path d="M12 2.2l2.94 6.05 6.66.92-4.83 4.63 1.16 6.6L12 17.3l-5.93 3.1 1.16-6.6L2.4 9.17l6.66-.92z"/></svg>';
const STAR_EMPTY = '<svg class="empty" viewBox="0 0 24 24"><path d="M12 2.2l2.94 6.05 6.66.92-4.83 4.63 1.16 6.6L12 17.3l-5.93 3.1 1.16-6.6L2.4 9.17l6.66-.92z"/></svg>';
function starsHtml(filled, total) { return STAR_SVG.repeat(filled) + STAR_EMPTY.repeat(total - filled); }

function renderHeroes() {
  for (const side of ['left', 'right']) {
    const cont = document.querySelector(`.slots[data-side="${side}"]`);
    if (!cont) continue;
    cont.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const id = TEAM[side][i], h = id && HERO[id];
      const slot = document.createElement('div');
      slot.className = 'slot' + (h ? ' filled' : '') + (selSlot.side === side && selSlot.idx === i ? ' sel' : '');
      slot.innerHTML = `<span class="idx">${i + 1}</span>` +
        (h ? `<img src="${h.portrait}" alt=""><span class="rm">×</span><span class="nm">${h.name}</span>` : '');
      slot.onclick = (e) => {
        if (e.target.classList.contains('rm')) { TEAM[side][i] = null; renderHeroes(); return; }
        selSlot = { side, idx: i }; renderHeroes();
      };
      cont.appendChild(slot);
    }
  }
  const ros = document.getElementById('roster');
  if (ros) {
    ros.innerHTML = '';
    const inplay = new Set([...TEAM.left, ...TEAM.right].filter(Boolean));
    const RARITY_MAP = { 5: 'legendary', 4: 'epic', 3: 'rare', 2: 'uncommon', 1: 'common' };
    const RARITY_LABEL = { mythic: 'Mythic', legendary: 'Legendary', epic: 'Epic', rare: 'Rare', uncommon: 'Uncommon', common: 'Common' };
    const RARITY_RANK = { mythic: -1, legendary: 0, epic: 1, rare: 2, uncommon: 3, common: 4 };
    const rarOf = (h) => h.rarity || RARITY_MAP[h.stars || 5] || 'legendary';
    // порядок: легендарные → эпические → рарные → обычные (common в конце), внутри — исходный порядок
    const rosterOrder = ROSTER.map((h, i) => [h, i]).sort((a, b) => (RARITY_RANK[rarOf(a[0])] - RARITY_RANK[rarOf(b[0])]) || (a[1] - b[1])).map((x) => x[0]);
    for (const h of rosterOrder) {
      const lvl = heroLevel(h.id);
      const clsKeys = Array.isArray(HERO_CLASS[h.id]) ? HERO_CLASS[h.id] : [HERO_CLASS[h.id]];
      const clsName = (CLASS_META[clsKeys[0]] || {}).name || '';
      const canUp = lvl < MAX_LVL && GOLD >= lvlCost(lvl);
      const rarity = h.rarity || RARITY_MAP[h.stars || 5] || 'legendary';
      const rarityLabel = RARITY_LABEL[rarity] || rarity;
      const passIco = h.passive && h.passive.icon
        ? `<img src="${h.passive.icon}" alt="">`
        : (h.passive ? (PASSIVE_ICON[h.passive.id] || '◆') : '★');
      const cs = combatStatsFor(h, lvl);
      const m = heroStatMult(h.id);
      const hp = Math.round(h.hp * m);
      const atk = Math.round(h.atk * m);
      const card = document.createElement('div');
      card.className = `card card--${rarity}` + (inplay.has(h.id) ? ' inplay' : '');
      const FRAME_MAP = { mythic: 'frame_mythic', legendary: 'frame_red', epic: 'frame_gold', rare: 'frame_blue', uncommon: 'frame_blue', common: 'frame_gray' };
      const frameFile = FRAME_MAP[rarity] || 'frame_blue';
      card.innerHTML =
        `<img class="pic" src="${h.card || h.portrait}" alt="">` +
        `<img class="frame" src="assets/ui/${frameFile}.png" alt="">` +
        (clsName ? `<div class="htag">${clsName}</div>` : '') +
        (canUp ? `<div class="hbang">!</div>` : '') +
        (inplay.has(h.id) ? `<div class="hassign">In Team</div>` : '') +
        `<div class="hskill">${passIco}</div>` +
        `<div class="hfoot">` +
        `<div class="card-stats">Lv.${lvl}</div>` +
        `<div class="cname">${h.name}</div>` +
        `<div class="cstars">${starsHtml(Math.min(5, 1 + Math.floor(lvl / 10)), 5)}</div>` +
        `</div>`;
      card.onclick = () => openHeroDetail(h.id);
      ros.appendChild(card);
    }
  }
}

// ── КАРТОЧКА ГЕРОЯ (детали, книга) ──
const CLASS_ICON = { dps:'⚔', aoe:'💥', control:'🌀', healer:'✚', tank:'🛡', support:'✦', assassin:'🗡' };
function skillIcon(a) {
  if (!a) return '◆';
  const byVfx = { melee:'⚔', proj:'🔮', shards:'❄', wave:'🌊', storm:'⚡', meteors:'☄',
    heal:'💚', buff:'🛡', holy:'✨', firewhirl:'🔥', watervortex:'🌊' };
  if (a.heal) return '💚'; if (a.shield) return '🛡'; if (a.revive) return '🕊';
  if (byVfx[a.vfx]) return byVfx[a.vfx];
  const st = (a.onHit || [])[0] && (a.onHit || [])[0].st;
  const bySt = { burn:'🔥', curse:'💀', frozen:'❄', stun:'✦', bleed:'🩸', slow:'🕸', wither:'☠', expose:'🎯' };
  return bySt[st] || '⚔';
}
const PASSIVE_ICON = { aegisgen:'🛡', dawnward:'✨', thorns:'🌵', bloodpact:'🩸', lifesteal:'🧛', warbanner:'⚔', aegisward:'🛡', stormreap:'⚡', frostaura:'❄', lichlord:'💀', plaguemark:'☠', sandarmor:'🏜', naturebond:'🌿', venomfang:'🕷', frostguard:'🧊', shadowstep:'🗡', miasma:'🍄', demonwrath:'👹', temporal:'⏳', predator:'🐾', moonborn:'🌙', luminance:'🦋', ironshell:'🐢', soulreap:'💀', valor:'🦁', deathmark:'☠', starblessing:'⭐', warcry:'🗡' };
let detailId = null;
function openHeroDetail(id) {
  const h = HERO[id]; if (!h) return;
  detailId = id;
  const m = heroStatMult(id), lvl = heroLevel(id);
  const clsKeys = Array.isArray(HERO_CLASS[id]) ? HERO_CLASS[id] : [HERO_CLASS[id]];
  document.getElementById('hmName').textContent = h.name;
  document.getElementById('hmStars').innerHTML = '★★★★★'; // легендарный — 5 золотых
  document.getElementById('hmArt').src = assetUrl(h.portrait);
  // классы (бейджи-щиты слева)
  document.getElementById('hmClasses').innerHTML = clsKeys.map((k) => {
    const cm = CLASS_META[k]; if (!cm) return '';
    return `<div class="hcls"><span class="shield" style="background:linear-gradient(${cm.col},${cm.col}bb)">${CLASS_ICON[k]||'◆'}</span>${cm.name}</div>`;
  }).join('');
  // навыки (3 способности + пассивка)
  const sc = (typeof HIT_COLOR !== 'undefined' && HIT_COLOR[id]) || '#b98a3e';
  const abs = h.abilities || [];
  const icoHtml = (obj, fallback) => obj.icon
    ? `<img class="ico" src="${obj.icon}" alt="">`
    : `<span class="ico emoji">${fallback}</span>`;
  let sk = abs.map((a) => {
    const tip = tipAttr(abilityDesc(a));
    const nm = tipAttr((a.name || '') + (a.ult ? ' (Ultimate)' : ''));
    const badge = (a.ult ? '★ ' : '') + 'Lv.' + lvl;
    return `<div class="skill${a.ult?' ult':''}" style="--sc:${sc}" data-tip="${tip}" data-name="${nm}">` +
      `${icoHtml(a, skillIcon(a))}<span class="lv">${badge}</span></div>`;
  }).join('');
  if (h.passive) {
    const pi = PASSIVE_ICON[h.passive.id] || '◆';
    sk += `<div class="skill pas" style="--sc:#c9a15a" data-tip="${tipAttr(h.passive.desc || h.passive.name)}" data-name="${tipAttr((h.passive.name || 'Passive') + ' (Passive)')}">` +
      `${icoHtml(h.passive, pi)}<span class="lv">Lv.${lvl}</span></div>`;
  }
  const skEl = document.getElementById('hmSkills');
  skEl.innerHTML = sk;
  skEl.querySelectorAll('.skill').forEach((el) => {
    const show = (x, y) => showTip(el.getAttribute('data-tip'), x, y, el.getAttribute('data-name'));
    el.onmousemove = (e) => show(e.clientX, e.clientY);
    el.onmouseleave = hideTip;
    el.onclick = (e) => { e.stopPropagation(); const r = el.getBoundingClientRect(); show(r.left, r.bottom); };
  });
  // тап вне навыка закрывает тултип (мобилка)
  skEl.onclick = null;
  // уровень + ёмкость
  document.getElementById('hmLvl').textContent = 'Lv. ' + lvl;
  document.getElementById('hmCap').textContent = 'Troop capacity: ' + (3000 + (lvl - 1) * 100);
  // реальные боевые статы (влияют на бой) — с ростом по уровню
  const cs = combatStatsFor(h, lvl);
  const magAff = magAffFor(h);
  const STR = Math.round(h.atk * m * (magAff < 0.5 ? 1 : 0.65));
  const INT = Math.round(h.atk * m * (magAff >= 0.5 ? 1 : 0.65));
  const pct = (x) => Math.round(x * 100) + '%';
  document.getElementById('hmStats').innerHTML =
    [['💪', 'STR', STR], ['🔮', 'INT', INT], ['❤', 'HP', Math.round(h.hp * m)], ['⚡', 'SPD', h.spd.toFixed(2)],
     ['🛡', 'DEF', pct(cs.def)], ['💥', 'CRIT', pct(cs.crit)], ['🎯', 'C.DMG', '×' + cs.critDmg.toFixed(2)],
     ['🌀', 'EVA', pct(cs.eva)], ['💨', 'A.SPD', pct(cs.dbl)]]
      .map(([i, l, v]) => `<div class="stat"><span class="si">${i}</span><span class="sl">${l}</span><span class="sv">${v}</span></div>`).join('');
  // кнопки
  const inplay = new Set([...TEAM.left, ...TEAM.right].filter(Boolean));
  const placeBtn = document.getElementById('hmPlace');
  placeBtn.textContent = inplay.has(id) ? '✓ In Team' : '⚔ Add to Team';
  placeBtn.disabled = inplay.has(id);
  const upBtn = document.getElementById('hmUp');
  if (lvl >= MAX_LVL) { upBtn.textContent = 'Max level'; upBtn.disabled = true; }
  else { upBtn.textContent = 'Upgrade · ' + lvlCost(lvl) + '💰'; upBtn.disabled = false; }
  document.getElementById('heroModal').hidden = false;
}
function closeHeroDetail() { document.getElementById('heroModal').hidden = true; detailId = null; hideTip(); }

// ── Магазин ──
window.buyShopItem = function(itemId) {
  const ITEMS = {
    gold500:    { cost: 50,  currency: 'gems', reward: { gold: 500 } },
    gold2000:   { cost: 180, currency: 'gems', reward: { gold: 2000 } },
    gold10k:    { cost: 800, currency: 'gems', reward: { gold: 10000 } },
    energy10:   { cost: 20,  currency: 'gems', reward: { energy: 10 } },
    energyfull: { cost: 50,  currency: 'gems', reward: { energyFull: true } },
    starter:    { cost: 49,  currency: 'stars', reward: { gold: 1000, gems: 200 } },
    warrior:    { cost: 149, currency: 'stars', reward: { gold: 5000, gems: 500 } },
    king:       { cost: 449, currency: 'stars', reward: { gold: 20000, gems: 2000 } },
  };
  const item = ITEMS[itemId]; if (!item) return;
  if (item.currency === 'gems') {
    if (GEMS < item.cost) { const el = document.getElementById('curGems'); if (el) { el.style.color = '#ff6a6a'; setTimeout(() => el.style.color = '', 450); } return; }
    GEMS -= item.cost;
  } else if (item.currency === 'stars') {
    alert('Star purchases will be available in Telegram. This is a demo version.');
    return;
  }
  if (item.reward.gold) { GOLD += item.reward.gold; RESOURCES.gold = GOLD; }
  if (item.reward.gems) { GEMS += item.reward.gems; RESOURCES.gems = GEMS; }
  if (item.reward.wood) RESOURCES.wood += item.reward.wood;
  if (item.reward.stone) RESOURCES.stone += item.reward.stone;
  if (item.reward.iron) RESOURCES.iron += item.reward.iron;
  if (item.reward.energy) ENERGY = Math.min(ENERGY_MAX, ENERGY + item.reward.energy);
  if (item.reward.energyFull) ENERGY = ENERGY_MAX;
  saveProgress(); updateTopbar();
  alert('Received!');
};

// ── Призыв ──
window.doSummon = function(count) {
  const cost = count === 1 ? 300 : 2500;
  if (GOLD < cost) { flashGold(); return; }
  GOLD -= cost;
  questProgress('summons', count);
  saveProgress(); updateTopbar();
  alert('Summon x' + count + '! (full mechanics coming soon)');
};
window.doPremiumSummon = function(count) {
  const cost = count === 1 ? 100 : 900;
  if (GEMS < cost) { const el = document.getElementById('curGems'); if (el) { el.style.color = '#ff6a6a'; setTimeout(() => el.style.color = '', 450); } return; }
  GEMS -= cost;
  questProgress('summons', count);
  saveProgress(); updateTopbar();
  alert('Elite summon x' + count + '! (full mechanics coming soon)');
};

// ── Обменник (Рынок) ──
const XCHG_RATE = 10;
const XCHG_DAILY_CAP = 10000;
let xchgDailyUsed = 0;
let xchgFrom = 'wood', xchgTo = 'gold', xchgAmount = 0;
const XCHG_RES_ICON = { gold: '🪙', gems: '💎', wood: '🪵', stone: '🪨', iron: '⛏' };

function initExchange() {
  const fromChips = document.getElementById('xchgFromChips');
  const toChips = document.getElementById('xchgToChips');
  if (!fromChips || !toChips) return;
  fromChips.querySelectorAll('.xchg-chip').forEach((c) => c.onclick = () => {
    xchgFrom = c.dataset.xfrom;
    if (xchgFrom === xchgTo) {
      const others = ['gold', 'wood', 'stone', 'iron'].filter((r) => r !== xchgFrom);
      xchgTo = others[0];
    }
    xchgAmount = 0;
    updateExchangeUI();
  });
  toChips.querySelectorAll('.xchg-chip').forEach((c) => c.onclick = () => {
    if (c.dataset.xto === xchgFrom) return;
    xchgTo = c.dataset.xto;
    updateExchangeUI();
  });
  document.querySelectorAll('[data-xpct]').forEach((b) => b.onclick = () => {
    const pct = +b.dataset.xpct / 100;
    const have = RESOURCES[xchgFrom] || 0;
    const left = XCHG_DAILY_CAP - xchgDailyUsed;
    const max = Math.floor(Math.min(have, left) / XCHG_RATE) * XCHG_RATE;
    xchgAmount = Math.floor(max * pct / XCHG_RATE) * XCHG_RATE;
    updateExchangeUI();
  });
  const slider = document.getElementById('xchgSlider');
  if (slider) slider.oninput = () => { xchgAmount = +slider.value; updateExchangeUI(); };
  const swapBtn = document.getElementById('xchgSwapBtn');
  if (swapBtn) swapBtn.onclick = doExchange;
  updateExchangeUI();
}

function updateExchangeUI() {
  const have = RESOURCES[xchgFrom] || 0;
  const left = XCHG_DAILY_CAP - xchgDailyUsed;
  const maxGive = Math.floor(Math.min(have, left) / XCHG_RATE) * XCHG_RATE;
  const give = Math.min(xchgAmount, maxGive);
  const get = Math.floor(give / XCHG_RATE);
  document.getElementById('xchgFromIcon').textContent = XCHG_RES_ICON[xchgFrom] || '?';
  document.getElementById('xchgToIcon').textContent = XCHG_RES_ICON[xchgTo] || '?';
  document.getElementById('xchgGiveVal').textContent = give.toLocaleString();
  document.getElementById('xchgGetVal').textContent = get.toLocaleString();
  const slider = document.getElementById('xchgSlider');
  if (slider) { slider.max = Math.max(0, maxGive); slider.value = give; }
  document.getElementById('xchgLimitText').textContent =
    `Daily limit: ${(XCHG_DAILY_CAP - xchgDailyUsed).toLocaleString()} / ${XCHG_DAILY_CAP.toLocaleString()}`;
  const pct = XCHG_DAILY_CAP > 0 ? Math.round((left / XCHG_DAILY_CAP) * 100) : 0;
  document.getElementById('xchgLimitBar').style.width = pct + '%';
  const swapBtn = document.getElementById('xchgSwapBtn');
  if (swapBtn) swapBtn.disabled = give <= 0;
  // update chip active states
  document.querySelectorAll('#xchgFromChips .xchg-chip').forEach((c) =>
    c.classList.toggle('on', c.dataset.xfrom === xchgFrom));
  document.querySelectorAll('#xchgToChips .xchg-chip').forEach((c) => {
    c.classList.toggle('on', c.dataset.xto === xchgTo);
    c.style.display = c.dataset.xto === xchgFrom ? 'none' : '';
  });
}

function doExchange() {
  const have = RESOURCES[xchgFrom] || 0;
  const left = XCHG_DAILY_CAP - xchgDailyUsed;
  const maxGive = Math.floor(Math.min(have, left) / XCHG_RATE) * XCHG_RATE;
  const give = Math.min(xchgAmount, maxGive);
  const get = Math.floor(give / XCHG_RATE);
  if (give <= 0 || get <= 0) return;
  RESOURCES[xchgFrom] -= give;
  RESOURCES[xchgTo] = (RESOURCES[xchgTo] || 0) + get;
  if (xchgFrom === 'gold') GOLD = RESOURCES.gold;
  if (xchgTo === 'gold') GOLD = RESOURCES.gold;
  xchgDailyUsed += give;
  xchgAmount = 0;
  saveProgress(); updateTopbar(); updateExchangeUI();
}

const CRAFT_RECIPES = {
  summonCard: { cost: { wood: 500, stone: 500 }, reward: { summonCards: 1 } },
  gems50: { cost: { gold: 2000 }, reward: { gems: 50 } },
};
window.craftRecipe = function(id) {
  const r = CRAFT_RECIPES[id]; if (!r) return;
  for (const [k, v] of Object.entries(r.cost)) {
    if ((RESOURCES[k] || 0) < v) {
      alert('Not enough resources!');
      return;
    }
  }
  for (const [k, v] of Object.entries(r.cost)) { RESOURCES[k] -= v; }
  for (const [k, v] of Object.entries(r.reward)) {
    RESOURCES[k] = (RESOURCES[k] || 0) + v;
    if (k === 'gold') GOLD = RESOURCES.gold;
    if (k === 'gems') GEMS = RESOURCES.gems;
  }
  saveProgress(); updateTopbar();
  alert('Received!');
};

// ── Суб-вкладки (универсальный переключатель) ──
function initSubTabs(attrPrefix, sections) {
  document.querySelectorAll(`[data-${attrPrefix}]`).forEach((t) => t.onclick = () => {
    document.querySelectorAll(`[data-${attrPrefix}]`).forEach((x) => x.classList.toggle('on', x === t));
    for (const [key, elId] of Object.entries(sections)) {
      const el = document.getElementById(elId); if (el) el.style.display = t.dataset[attrPrefix] === key ? '' : 'none';
    }
  });
}

window.closeBldPanel = closeBldPanel;
window.showView = showView;

window.addEventListener('DOMContentLoaded', async () => {
  loadProgress();
  // Ядро (фоны + все эффекты, 3.7 МБ) — в ПРОСТОЕ. Движок теперь поднимается
  // заранее, с экрана города (prewarmArenaEngine), и качать здесь мегабайты
  // наперегонки с самим приложением незачем: бою хватит своего набора.
  preloadCoreRestIdle();
  // канвас подстраивается под форму контейнера (поворот телефона, открытие боя)
  layoutStage();
  try {
    const host = cvs.parentElement;
    if (host && window.ResizeObserver) new ResizeObserver(() => layoutStage()).observe(host);
  } catch (_) {}
  window.addEventListener('resize', layoutStage);
  window.addEventListener('orientationchange', () => setTimeout(layoutStage, 60));

  // ── МОСТ AGE-OF-BLOOD: поднимаем ПЕРВЫМ, до всего остального ─────────────
  //
  // Раньше слушатель message и сигнал ba:ready стояли ПОСЛЕ `await apiInit()`
  // — сетевого запроса авторизации арены. На серверлесс-бэкенде он отвечает
  // ~2.5 с (замер на проде), и всё это время реплей от AoB уходил в документ
  // без слушателя: игрок смотрел чёрный экран ровно столько, сколько шёл
  // чужой боту запрос. Бою эта авторизация не нужна вовсе — в embedded-режиме
  // ни город, ни ресурсы не показываются.
  //
  // Теперь мост поднимается сразу после layoutStage, а apiInit уходит в фон.
  const launchBattle = async (teamL, teamR) => {
    const clean = (a) => (Array.isArray(a) ? a : String(a || '').split(',')).map((s) => String(s).trim()).filter(Boolean).filter((id) => HERO[id]).slice(0, 3);
    const L = clean(teamL), R = clean(teamR);
    if (!L.length || !R.length) return false;
    TEAM.left = [L[0] || null, L[1] || null, L[2] || null];
    TEAM.right = [R[0] || null, R[1] || null, R[2] || null];
    await Promise.all([preloadBattleCore([...L, ...R], []), preloadHeroes([...L, ...R])]);
    audioOn(); showView('battle'); restart();
    try { window.parent && window.parent.postMessage({ type: 'ba:battleStarted' }, '*'); } catch (_) {}
    try { window.parent && window.parent !== window && window.parent.postMessage({ type: 'ba:battleFirstFrame' }, '*'); } catch (_) {}
    preloadCoreRestIdle();
    return true;
  };
  window.addEventListener('message', (ev) => {
    const d = ev && ev.data;
    if (d && d.type === 'ba:startBattle') launchBattle(d.teamL, d.teamR);
    else if (d && d.type === 'ba:replay') launchReplay(d);
    else if (d && d.type === 'ba:setSpeed') setSpeed(d.speed);   // кнопка ускорения в AoB
    else if (d && d.type === 'ba:skip') skipBattle();             // кнопка «Пропустить» в AoB
    // Прогрев спрайтов состава ДО нажатия «В бой» (AoB шлёт с экрана этажа).
    else if (d && d.type === 'ba:warm') warmHeroes([...(d.teamL || []), ...(d.teamR || [])]);
    // Хост прячет/показывает бой: скрытый движок не рисует и не звучит.
    else if (d && d.type === 'ba:pause') pauseLoop();
    else if (d && d.type === 'ba:resume') { if (!EMBEDDED || REPLAY.on || replayLoading) resumeLoop(); }
    else if (d && d.type === 'ba:abort') abortReplay(d.nonce);
    // Тап по сцене из приложения: какой статус под пальцем. Подсказку рисует
    // хост (со своими переводами), движок лишь отвечает, что там.
    else if (d && d.type === 'ba:tap') {
      const hit = statusHitAt(Number(d.x) || 0, Number(d.y) || 0);
      try {
        window.parent && window.parent !== window && window.parent.postMessage({
          type: 'ba:statusTip', nonce: activeReplayNonce, x: d.x, y: d.y,
          status: hit ? hit.type : null, n: hit ? (hit.n || 0) : 0,
        }, '*');
      } catch (_) {}
    }
  });
  window.BA_startBattle = launchBattle;
  window.BA_replay = launchReplay;
  try { if (window.__BA_PENDING_REPLAY) { launchReplay(window.__BA_PENDING_REPLAY); window.__BA_PENDING_REPLAY = null; } } catch (_) {}
  try {
    const qp0 = new URLSearchParams(location.search);
    if (qp0.get('speed')) setSpeed(qp0.get('speed'));   // сохранённая скорость игрока (AoB)
    if (qp0.has('teamL') && qp0.has('teamR')) launchBattle(qp0.get('teamL'), qp0.get('teamR'));
  } catch (_) {}
  // Рукопожатие с ArenaBattleView: слушатель зарегистрирован — движок готов.
  // logVersion — какой формат серверного лога этот движок умеет показывать
  // (BATTLE_LOG_VERSION в backend/combat-engine.js): лог новее — хост пересоздаст движок.
  try { window.parent && window.parent !== window && window.parent.postMessage({ type: 'ba:ready', logVersion: ENGINE_LOG_VERSION }, '*'); } catch (_) {}
  // Встроенному движку цикл нужен сразу (он на паузе до реплея), а не после
  // авторизации и загрузки всего ядра ниже.
  if (EMBEDDED) startLoop();

  // Авторизация арены — в фоне: её ждёт только СВОЙ интерфейс игры (город,
  // ресурсы, ростер), который в embedded-режиме скрыт целиком.
  // Встроенному бою авторизация арены не нужна вовсе: раньше каждый старт
  // iframe слал /api/init приложения и брал блокировку игрока (USER_BUSY).
  if (!EMBEDDED) await apiInit();
  document.addEventListener('click', (e) => { if (!e.target.closest('[data-tip]')) hideTip(); });
  // тап по бейджу статуса в бою — показать что это и что делает
  cvs.addEventListener('click', (e) => {
    const hit = statusHitAt(e.clientX, e.clientY);
    if (hit) { e.stopPropagation(); showTip(statusTipText(hit), e.clientX, e.clientY); }
  });
  // алтарь призыва — переключение кристальный/золотой
  document.querySelectorAll('.altar__tab').forEach((t) => t.onclick = () => {
    document.querySelectorAll('.altar__tab').forEach((x) => x.classList.toggle('on', x === t));
    const which = t.dataset.altar;
    const crystal = document.getElementById('altarCrystal');
    const gold = document.getElementById('altarGold');
    if (crystal) crystal.style.display = which === 'crystal' ? '' : 'none';
    if (gold) gold.style.display = which === 'gold' ? '' : 'none';
  });
  // обменник
  initExchange();
  const speedOrb = document.getElementById('speedOrb');
  if (speedOrb) speedOrb.onclick = () => { audioOn(); const cur = +speedOrb.dataset.speed; const next = cur >= 3 ? 1 : cur + 1; speedOrb.dataset.speed = next; speedOrb.querySelector('.speed-orb__n').textContent = next; setSpeed(next); };
  document.getElementById('restart').onclick = () => { audioOn(); restart(); };
  // нижняя навигация
  document.querySelectorAll('#bottomnav .nav').forEach((n) => n.onclick = () => { audioOn(); showView(n.dataset.view); });
  // панель здания
  document.getElementById('bldClose').onclick = closeBldPanel;
  // детали героя (книга)
  document.getElementById('hclose').onclick = closeHeroDetail;
  document.getElementById('heroModal').onclick = (e) => { if (e.target.id === 'heroModal') closeHeroDetail(); };
  document.getElementById('hmPlace').onclick = () => {
    if (!detailId) return;
    // ставим в первый свободный слот выбранной стороны героя
    const side = HERO[detailId].side === 'right' ? 'right' : 'left';
    let idx = TEAM[side].findIndex((x) => !x);
    if (idx < 0) idx = 2;
    selSlot = { side, idx };
    placeHero(detailId);
    openHeroDetail(detailId); // обновить кнопку
  };
  document.getElementById('hmUp').onclick = () => { if (detailId) { levelUpHero(detailId); openHeroDetail(detailId); } };
  const startBattle = () => {
    if (!TEAM.left.filter(Boolean).length || !TEAM.right.filter(Boolean).length) return;
    audioOn(); showView('battle'); restart();
  };
  const tb = document.getElementById('toBattle'); if (tb) tb.onclick = startBattle;
  // (мост AoB и ba:ready подняты выше — до apiInit)
  checkLoginStreak();
  collectPassiveIncome();
  // вкладки внутри «Герои» (Расстановка / Коллекция)
  document.querySelectorAll('[data-htab]').forEach((t) => t.onclick = () => {
    document.querySelectorAll('[data-htab]').forEach((x) => x.classList.toggle('on', x === t));
    const fp = document.getElementById('formPanel'); if (fp) fp.style.display = t.dataset.htab === 'form' ? '' : 'none';
  });
  updateTopbar(); renderHome();
  // звук: инициализация при первом действии пользователя (политика автоплея)
  window.addEventListener('pointerdown', audioOn, { once: false });
  const muteBtn = document.getElementById('mute');
  if (muteBtn) muteBtn.onclick = () => {
    audioOn(); muted = !muted;
    muteBtn.classList.toggle('on', !muted);
    muteBtn.textContent = muted ? '🔇' : '🔊';
  };
  // Встроенный: ни всё ядро (≈105 МБ в декоде, догрузится в простое), ни
  // локальный бой — юнитов соберёт реплей.
  if (!EMBEDDED) { await preload(); buildUnits(); startLoop(); }

  // debug: ?fx=meteor|ice|heal — непрерывно спавнит эффект для визуальной проверки
  const fxDbg = new URLSearchParams(location.search).get('fx');
  if (fxDbg) setInterval(() => {
    const L = units.find((u) => u.side === 'left' && u.hp > 0);
    const R = units.find((u) => u.side === 'right' && u.hp > 0);
    if (fxDbg === 'meteor' && R && L) spawnMeteors(R, L);
    if (fxDbg === 'ice' && R) spawnShards(R.x, R.y, '#7fd8ff', true);
    if (fxDbg === 'heal' && L) spawnHealFx(L);
  }, 750);
});
