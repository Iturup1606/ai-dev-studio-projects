import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './KingdomMap.css';

// В production (Vercel) — относительный /api на том же домене; локально — backend на 3001.
const API_URL = import.meta.env.PROD
  ? ''
  : (import.meta.env.VITE_API_URL || 'http://localhost:3001');

const ASSETS = {
  grass: '/images/kingdom/kingdom-tile-grass.png',
  decor: {
    forest: '/images/kingdom/kingdom-decor-forest.png',
    mountain: '/images/kingdom/kingdom-decor-mountain.png',
    river: '/images/kingdom/kingdom-decor-river.png',
    bridge: '/images/kingdom/kingdom-decor-bridge.png',
    road: '/images/kingdom/kingdom-decor-road.png',
  },
  mine: {
    gold: '/images/kingdom/kingdom-mine-gold.png',
    wood: '/images/kingdom/kingdom-mine-wood.png',
    stone: '/images/kingdom/kingdom-mine-stone.png',
    iron: '/images/kingdom/kingdom-mine-iron.png',
  },
  castle: '/images/kingdom/kingdom-castle.png',
  troop: '/images/kingdom/kingdom-troop.png',
};

const DECOR_SCALE = { forest: 1.5, mountain: 2.0, river: 1.1, bridge: 1.15, road: 1.05 };
const MINE_SCALE = 1.4;
const CASTLE_SCALE = 1.8;

const MINE_ICONS = { gold: '🪙', wood: '🪵', stone: '🪨', iron: '⚙️' };
const MINE_NAMES = {
  gold: 'Золотая шахта', wood: 'Лесопилка', stone: 'Каменоломня', iron: 'Железный рудник',
};

function fmtTime(ms) {
  if (ms <= 0) return '00:00';
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function interpolateMarch(m, now) {
  if (!m) return null;
  const span = m.arriveAt - m.departAt;
  const t = span <= 0 ? 1 : Math.min(1, Math.max(0, (now - m.departAt) / span));
  return {
    ...m,
    x: m.fromX + (m.toX - m.fromX) * t,
    y: m.fromY + (m.toY - m.fromY) * t,
    msLeft: Math.max(0, m.arriveAt - now),
  };
}

function terrainFromWorld(world) {
  const m = new Map();
  (world?.terrain || []).forEach(t => m.set(`${t.x},${t.y}`, t.kind));
  return m;
}

export default function KingdomMap({ userId, heroes, api, onError, onUserUpdate }) {
  const viewportRef = useRef(null);
  const dragRef = useRef(null);

  const [world, setWorld] = useState(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [viewSize, setViewSize] = useState({ w: 360, h: 640 });
  const [selected, setSelected] = useState(null);
  const [pickedHeroes, setPickedHeroes] = useState([]);
  const [sending, setSending] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [collectingAll, setCollectingAll] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [localError, setLocalError] = useState('');

  const mapSize = world?.size || 22;
  const castle = world?.castle || world?.camp;

  const cell = useMemo(() => {
    if (!viewSize.w || !mapSize) return 38;
    const fitW = (viewSize.w - 16) / mapSize;
    const fitH = (viewSize.h - 130) / mapSize;
    return Math.floor(Math.min(fitW, fitH, 42));
  }, [viewSize.w, viewSize.h, mapSize]);

  const applyWorld = useCallback((data) => {
    setWorld(data);
    setLocalError('');
  }, []);

  const fitWholeMap = useCallback(() => {
    if (!viewSize.w || !mapSize) return;
    const mw = mapSize * cell;
    const mh = mapSize * cell;
    setPan({
      x: (viewSize.w - mw) / 2,
      y: Math.max(48, (viewSize.h - mh - 100) / 2),
    });
  }, [viewSize.w, viewSize.h, mapSize, cell]);

  const focusCastle = useCallback(() => {
    fitWholeMap();
    setSelected(null);
  }, [fitWholeMap]);

  const streamUrl = useMemo(() => {
    if (!userId) return null;
    return `${API_URL}/api/kingdom/stream?userId=${encodeURIComponent(userId)}`;
  }, [userId]);

  useEffect(() => {
    if (!streamUrl) return undefined;
    let es;
    try {
      es = new EventSource(streamUrl);
      es.onmessage = (ev) => {
        try { applyWorld(JSON.parse(ev.data)); } catch { /* ignore */ }
      };
      es.onerror = () => {
        es.close();
        api?.(`/api/kingdom/view?userId=${encodeURIComponent(userId)}`)
          .then(applyWorld)
          .catch(e => setLocalError(e.message));
      };
    } catch (e) {
      setLocalError(e.message);
    }
    return () => es?.close();
  }, [streamUrl, api, applyWorld, userId]);

  useEffect(() => {
    let raf;
    const tick = () => { setNow(Date.now()); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => {
      setViewSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    ro.observe(el);
    setViewSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (world?.size) fitWholeMap();
  }, [world?.size, cell, viewSize.w, fitWholeMap]);

  const terrainMap = useMemo(() => terrainFromWorld(world), [world?.terrain]);

  const visibleRange = useMemo(() => {
    const pad = 5;
    const x0 = Math.max(0, Math.floor(-pan.x / cell) - pad);
    const y0 = Math.max(0, Math.floor(-pan.y / cell) - pad);
    const x1 = Math.min(mapSize, Math.ceil((viewSize.w - pan.x) / cell) + pad);
    const y1 = Math.min(mapSize, Math.ceil((viewSize.h - pan.y) / cell) + pad);
    return { x0, y0, x1, y1 };
  }, [pan.x, pan.y, viewSize.w, viewSize.h, mapSize, cell]);

  const grassTiles = useMemo(() => {
    const tiles = [];
    for (let y = visibleRange.y0; y < visibleRange.y1; y += 1) {
      for (let x = visibleRange.x0; x < visibleRange.x1; x += 1) {
        tiles.push({ x, y });
      }
    }
    return tiles;
  }, [visibleRange]);

  const decorTiles = useMemo(() => {
    const tiles = [];
    terrainMap.forEach((kind, key) => {
      const [x, y] = key.split(',').map(Number);
      if (x >= visibleRange.x0 && x < visibleRange.x1 && y >= visibleRange.y0 && y < visibleRange.y1) {
        tiles.push({ x, y, kind });
      }
    });
    return tiles;
  }, [terrainMap, visibleRange]);

  function cellFromEvent(e) {
    const rect = viewportRef.current.getBoundingClientRect();
    const clientX = e.clientX ?? e.changedTouches?.[0]?.clientX;
    const clientY = e.clientY ?? e.changedTouches?.[0]?.clientY;
    return {
      x: Math.floor((clientX - rect.left - pan.x) / cell),
      y: Math.floor((clientY - rect.top - pan.y) / cell),
    };
  }

  function onPointerDown(e) {
    if (e.target.closest('.kingdom-panel, .kingdom-hud-btn, .kingdom-passive-bar')) return;
    viewportRef.current?.setPointerCapture?.(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y, moved: false };
  }

  function onPointerMove(e) {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragRef.current.moved = true;
    dragRef.current.lastPan = { x: dragRef.current.panX + dx, y: dragRef.current.panY + dy };
    setPan(dragRef.current.lastPan);
  }

  function onPointerUp(e) {
    if (!dragRef.current) return;
    if (!dragRef.current.moved) {
      const c = cellFromEvent(e);
      const node = (world?.nodes || []).find(n => n.x === c.x && n.y === c.y);
      if (node) setSelected({ x: c.x, y: c.y, nodeId: node.id });
      else setSelected(null);
    }
    dragRef.current = null;
  }

  function spriteStyle(x, y, scale = 1) {
    const w = cell * scale;
    const h = cell * scale;
    return {
      left: x * cell + (cell - w) / 2,
      top: y * cell + cell - h + cell * 0.05,
      width: w,
      height: h,
    };
  }

  async function sendMarch() {
    if (!selected || sending || !api) return;
    setSending(true);
    try {
      const data = await api('/api/kingdom/march', {
        userId, toX: selected.x, toY: selected.y, heroUids: pickedHeroes,
      });
      if (data.user) onUserUpdate?.(data.user);
      setPickedHeroes([]);
      setSelected(null);
    } catch (err) {
      setLocalError(err.message);
      onError?.(err.message);
    } finally {
      setSending(false);
    }
  }

  async function collectAllMines() {
    if (!api || collectingAll) return;
    setCollectingAll(true);
    try {
      const data = await api('/api/kingdom/collect-all', { userId });
      if (data.user) onUserUpdate?.(data.user);
    } catch (err) {
      setLocalError(err.message);
    } finally {
      setCollectingAll(false);
    }
  }

  async function collectMine(nodeId) {
    if (!api || collecting) return;
    setCollecting(true);
    try {
      const data = await api('/api/kingdom/collect', { userId, nodeId });
      if (data.user) onUserUpdate?.(data.user);
    } catch (err) {
      setLocalError(err.message);
    } finally {
      setCollecting(false);
    }
  }

  const mapW = mapSize * cell;
  const mapH = mapSize * cell;
  const nodes = world?.nodes || [];
  const garrisons = world?.garrisons || [];
  const marches = (world?.marches || []).map(m => interpolateMarch(m, now)).filter(Boolean);
  const myMarch = interpolateMarch(world?.myMarch, now);

  const visibleNodes = nodes.filter(n =>
    n.x >= visibleRange.x0 && n.x < visibleRange.x1 && n.y >= visibleRange.y0 && n.y < visibleRange.y1,
  );

  const selectedNode = selected
    ? nodes.find(n => n.id === selected.nodeId || (n.x === selected.x && n.y === selected.y))
    : null;
  const needsHeroes = selectedNode && !selectedNode.isMine;
  const canCollect = selectedNode?.isMine && (selectedNode.accumulated || 0) > 0;
  const ownedCount = nodes.filter(n => n.isMine).length;
  const passiveRates = world?.passiveRates || {};
  const totalAccumulated = world?.totalAccumulated || 0;
  const hourlyLine = ['gold', 'wood', 'stone', 'iron']
    .filter(k => passiveRates[k])
    .map(k => `${MINE_ICONS[k]}${passiveRates[k]}`)
    .join(' · ');

  return (
    <div className="kingdom-map-screen">
      {!world && !localError && <div className="kingdom-loading">Загрузка карты…</div>}
      {localError && (
        <div className="kingdom-error-overlay">
          <p>{localError}</p>
          <button type="button" onClick={() => setLocalError('')}>Закрыть</button>
        </div>
      )}

      <div
        ref={viewportRef}
        className="kingdom-viewport"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div
          className="kingdom-map-layer"
          style={{ width: mapW, height: mapH, transform: `translate3d(${pan.x}px, ${pan.y}px, 0)` }}
        >
          {grassTiles.map(t => (
            <div
              key={`g-${t.x}-${t.y}`}
              className="kingdom-tile kingdom-tile--grass"
              style={{ left: t.x * cell, top: t.y * cell, width: cell, height: cell }}
            >
              <img src={ASSETS.grass} className="kingdom-tile__img" alt="" draggable={false} />
            </div>
          ))}

          {decorTiles.map(t => (
            <div
              key={`d-${t.x}-${t.y}`}
              className={`kingdom-decor kingdom-decor--${t.kind}`}
              style={spriteStyle(t.x, t.y, DECOR_SCALE[t.kind] || 1)}
            >
              <img src={ASSETS.decor[t.kind]} className="kingdom-decor__img" alt="" draggable={false} />
            </div>
          ))}

          {castle && (
            <div className="kingdom-castle" style={spriteStyle(castle.x, castle.y, CASTLE_SCALE)} title="Ваш замок">
              <img src={ASSETS.castle} className="kingdom-sprite kingdom-sprite--castle" alt="" draggable={false} />
            </div>
          )}

          <svg className="kingdom-paths" width={mapW} height={mapH}>
            {marches.map(m => (
              <line
                key={m.id}
                x1={m.fromX * cell + cell / 2}
                y1={m.fromY * cell + cell / 2}
                x2={m.x * cell + cell / 2}
                y2={m.y * cell + cell / 2}
                className="kingdom-path-line"
              />
            ))}
            {myMarch && (
              <line
                x1={myMarch.fromX * cell + cell / 2}
                y1={myMarch.fromY * cell + cell / 2}
                x2={myMarch.x * cell + cell / 2}
                y2={myMarch.y * cell + cell / 2}
                className="kingdom-path-line kingdom-path-line--mine"
              />
            )}
          </svg>

          {selectedNode && (
            <div
              className="kingdom-cell--sel"
              style={{ left: selectedNode.x * cell, top: selectedNode.y * cell, width: cell, height: cell }}
            />
          )}

          {visibleNodes.map(n => (
            <div
              key={n.id}
              className={`kingdom-node ${n.isMine ? 'kingdom-node--owned' : ''} ${n.ownerId && !n.isMine ? 'kingdom-node--enemy' : ''} ${n.isMine && n.accumulated > 0 ? 'kingdom-node--ready' : ''}`}
              style={spriteStyle(n.x, n.y, MINE_SCALE)}
            >
              <img src={ASSETS.mine[n.resType] || ASSETS.mine.gold} className="kingdom-sprite kingdom-sprite--mine" alt="" draggable={false} />
              <span className="kingdom-node__lvl">{n.level}</span>
              {n.isMine && n.accumulated > 0 && <span className="kingdom-node__stock">+{n.accumulated}</span>}
            </div>
          ))}

          {garrisons.filter(g =>
            g.x >= visibleRange.x0 && g.x < visibleRange.x1 && g.y >= visibleRange.y0 && g.y < visibleRange.y1,
          ).map((g, i) => (
            <div key={`gar-${i}`} className="kingdom-garrison" style={spriteStyle(g.x, g.y, 1.1)}>
              <img src={ASSETS.troop} className="kingdom-sprite kingdom-sprite--troop" alt="" draggable={false} />
            </div>
          ))}

          {marches.map(m => (
            <div
              key={`t-${m.id}`}
              className="kingdom-troop"
              style={{
                left: m.x * cell + cell / 2 - cell * 0.45,
                top: m.y * cell + cell / 2 - cell * 0.45,
                width: cell * 0.9,
                height: cell * 0.9,
              }}
            >
              <img src={ASSETS.troop} className="kingdom-sprite kingdom-sprite--troop" alt="" draggable={false} />
              <span className="kingdom-troop__timer">{fmtTime(m.msLeft)}</span>
            </div>
          ))}
        </div>
      </div>

      {world && (
        <div className="kingdom-mine-banner">
          ⛏️ {nodes.length}/{world.mineTotal} шахт · ваших {ownedCount}
          {hourlyLine && <span className="kingdom-mine-banner__rates">+{hourlyLine}/ч</span>}
        </div>
      )}

      {world && ownedCount > 0 && (
        <div className="kingdom-passive-bar">
          <span className="kingdom-passive-bar__info">Накоплено: <strong>{totalAccumulated}</strong></span>
          <button type="button" className="kingdom-passive-bar__btn" disabled={collectingAll || totalAccumulated <= 0} onClick={collectAllMines}>
            {collectingAll ? '…' : '📦 Собрать всё'}
          </button>
        </div>
      )}

      <button type="button" className="kingdom-hud-btn kingdom-hud-btn--camp" onClick={focusCastle} title="К замку">🏰</button>

      {myMarch && (
        <div className="kingdom-march-banner">
          <span>🚩 Поход на шахту</span>
          <strong>{fmtTime(myMarch.msLeft)}</strong>
        </div>
      )}

      {selectedNode && !myMarch && (
        <div className="kingdom-panel">
          <div className="kingdom-panel__head">
            <h3>{MINE_NAMES[selectedNode.resType] || 'Шахта'} ур. {selectedNode.level}</h3>
            <button type="button" className="kingdom-panel__close" onClick={() => setSelected(null)}>✕</button>
          </div>
          <p className="kingdom-panel__desc">
            {MINE_ICONS[selectedNode.resType]}{' '}
            {selectedNode.isMine
              ? `Ваша · +${selectedNode.rate || 0}/ч · накоплено ${selectedNode.accumulated || 0}`
              : selectedNode.ownerId ? `Занята: ${selectedNode.ownerName}` : 'Нейтральная — отправь отряд'}
          </p>
          {needsHeroes && (
            <div className="kingdom-panel__heroes">
              <p className="kingdom-panel__sub">Выбери до 3 героев</p>
              <div className="kingdom-hero-picks">
                {heroes.map(h => (
                  <button key={h.uid} type="button" className={`kingdom-hero-pick ${pickedHeroes.includes(h.uid) ? 'kingdom-hero-pick--on' : ''}`} onClick={() => setPickedHeroes(prev => prev.includes(h.uid) ? prev.filter(u => u !== h.uid) : prev.length >= 3 ? prev : [...prev, h.uid])}>
                    <img src={h.image || '/images/heroes/placeholder.png'} alt="" />
                    <span>{h.name.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {canCollect && (
            <button type="button" className="kingdom-panel__collect" disabled={collecting} onClick={() => collectMine(selectedNode.id)}>
              {collecting ? 'Сбор…' : `📦 Собрать ${selectedNode.accumulated} ${MINE_ICONS[selectedNode.resType]}`}
            </button>
          )}
          {!selectedNode.isMine && (
            <button type="button" className="kingdom-panel__march" disabled={sending || (needsHeroes && !pickedHeroes.length)} onClick={sendMarch}>
              {sending ? 'Отправка…' : '🚩 Захватить'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
