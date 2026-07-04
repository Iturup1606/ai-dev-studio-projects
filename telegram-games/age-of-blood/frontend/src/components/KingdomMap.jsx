import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './KingdomMap.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

const ASSETS = {
  grass: '/images/kingdom/kingdom-iso-grass.png',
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

const DECOR_SCALE = { forest: 1.35, mountain: 1.7, river: 1.05, bridge: 1.1, road: 1.0 };
const MINE_SCALE = 1.15;
const CASTLE_SCALE = 2.2;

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

function isoPos(x, y, mapSize, tileW, tileH) {
  const ox = mapSize * (tileW / 2);
  return {
    left: ox + (x - y) * (tileW / 2),
    top: (x + y) * (tileH / 2),
  };
}

function isoCenter(x, y, mapSize, tileW, tileH) {
  const p = isoPos(x, y, mapSize, tileW, tileH);
  return { x: p.left + tileW / 2, y: p.top + tileH / 2 };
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

  const mapSize = world?.size || 20;
  const castle = world?.castle || world?.camp;

  const tileW = useMemo(() => {
    if (!viewSize.w || !mapSize) return 48;
    const fitW = (viewSize.w - 12) / mapSize;
    const fitH = ((viewSize.h - 100) / (mapSize + 0.5)) * 2;
    return Math.floor(Math.min(fitW, fitH, 54));
  }, [viewSize.w, viewSize.h, mapSize]);

  const tileH = tileW / 2;
  const mapW = mapSize * tileW;
  const mapH = (mapSize + 1) * tileH;

  const applyWorld = useCallback((data) => {
    setWorld(data);
    setLocalError('');
  }, []);

  const fitWholeMap = useCallback(() => {
    if (!viewSize.w || !mapSize) return;
    setPan({
      x: (viewSize.w - mapW) / 2,
      y: Math.max(4, (viewSize.h - mapH - 88) / 2),
    });
  }, [viewSize.w, viewSize.h, mapW, mapH, mapSize]);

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
  }, [world?.size, tileW, viewSize.w, fitWholeMap]);

  const terrainMap = useMemo(() => terrainFromWorld(world), [world?.terrain]);

  const grassTiles = useMemo(() => {
    const tiles = [];
    for (let y = 0; y < mapSize; y += 1) {
      for (let x = 0; x < mapSize; x += 1) {
        tiles.push({ x, y, z: x + y });
      }
    }
    return tiles.sort((a, b) => a.z - b.z);
  }, [mapSize]);

  const decorTiles = useMemo(() => {
    const tiles = [];
    terrainMap.forEach((kind, key) => {
      const [x, y] = key.split(',').map(Number);
      tiles.push({ x, y, kind, z: x + y });
    });
    return tiles.sort((a, b) => a.z - b.z);
  }, [terrainMap]);

  function cellFromEvent(e) {
    const rect = viewportRef.current.getBoundingClientRect();
    const clientX = e.clientX ?? e.changedTouches?.[0]?.clientX;
    const clientY = e.clientY ?? e.changedTouches?.[0]?.clientY;
    const mx = clientX - rect.left - pan.x;
    const my = clientY - rect.top - pan.y;
    const ox = mapSize * (tileW / 2);
    const gx = ((mx - ox) / (tileW / 2) + my / (tileH / 2)) / 2;
    const gy = (my / (tileH / 2) - (mx - ox) / (tileW / 2)) / 2;
    return { x: Math.floor(gx), y: Math.floor(gy) };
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

  function focusCastle() {
    if (!castle) { fitWholeMap(); return; }
    setSelected(null);
    const p = isoPos(castle.x, castle.y, mapSize, tileW, tileH);
    setPan({
      x: viewSize.w / 2 - p.left - tileW / 2,
      y: viewSize.h / 2 - p.top - tileH,
    });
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

  function spriteBox(x, y, scale = 1) {
    const p = isoPos(x, y, mapSize, tileW, tileH);
    const w = tileW * scale;
    const h = tileW * scale * 0.9;
    return {
      left: p.left + (tileW - w) / 2,
      top: p.top + tileH - h * 0.92,
      width: w,
      height: h,
      zIndex: x + y,
    };
  }

  const nodes = world?.nodes || [];
  const garrisons = world?.garrisons || [];
  const marches = (world?.marches || []).map(m => interpolateMarch(m, now)).filter(Boolean);
  const myMarch = interpolateMarch(world?.myMarch, now);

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
        className="kingdom-viewport kingdom-viewport--iso"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="kingdom-fog" aria-hidden />
        <div className="kingdom-sky-glow" aria-hidden />

        <div
          className="kingdom-map-layer kingdom-map-layer--iso"
          style={{ width: mapW, height: mapH, transform: `translate3d(${pan.x}px, ${pan.y}px, 0)` }}
        >
          {grassTiles.map(t => {
            const p = isoPos(t.x, t.y, mapSize, tileW, tileH);
            return (
              <div
                key={`g-${t.x}-${t.y}`}
                className="kingdom-iso-tile"
                style={{ left: p.left, top: p.top, width: tileW, height: tileH, zIndex: t.z }}
              >
                <img src={ASSETS.grass} className="kingdom-iso-tile__img" alt="" draggable={false} />
              </div>
            );
          })}

          {decorTiles.map(t => {
            const scale = DECOR_SCALE[t.kind] || 1;
            const box = spriteBox(t.x, t.y, scale);
            return (
              <div
                key={`d-${t.x}-${t.y}`}
                className={`kingdom-decor kingdom-decor--${t.kind} kingdom-decor--iso`}
                style={box}
              >
                <img src={ASSETS.decor[t.kind]} className="kingdom-decor__img" alt="" draggable={false} />
              </div>
            );
          })}

          {castle && (() => {
            const box = spriteBox(castle.x, castle.y, CASTLE_SCALE);
            return (
              <div className="kingdom-castle" style={box} title="Ваш замок">
                <img src={ASSETS.castle} className="kingdom-sprite kingdom-sprite--castle" alt="" draggable={false} />
              </div>
            );
          })()}

          <svg className="kingdom-paths" width={mapW} height={mapH}>
            {marches.map(m => {
              const a = isoCenter(m.fromX, m.fromY, mapSize, tileW, tileH);
              const b = isoCenter(m.x, m.y, mapSize, tileW, tileH);
              return <line key={m.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="kingdom-path-line" />;
            })}
            {myMarch && (() => {
              const a = isoCenter(myMarch.fromX, myMarch.fromY, mapSize, tileW, tileH);
              const b = isoCenter(myMarch.x, myMarch.y, mapSize, tileW, tileH);
              return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="kingdom-path-line kingdom-path-line--mine" />;
            })()}
          </svg>

          {selectedNode && (() => {
            const p = isoPos(selectedNode.x, selectedNode.y, mapSize, tileW, tileH);
            return (
              <div
                className="kingdom-cell--sel kingdom-cell--sel-iso"
                style={{ left: p.left, top: p.top, width: tileW, height: tileH, zIndex: selectedNode.x + selectedNode.y + 1 }}
              />
            );
          })()}

          {nodes.map(n => {
            const box = spriteBox(n.x, n.y, MINE_SCALE);
            return (
              <div
                key={n.id}
                className={`kingdom-node ${n.isMine ? 'kingdom-node--owned' : ''} ${n.ownerId && !n.isMine ? 'kingdom-node--enemy' : ''} ${n.isMine && n.accumulated > 0 ? 'kingdom-node--ready' : ''}`}
                style={box}
              >
                <img src={ASSETS.mine[n.resType] || ASSETS.mine.gold} className="kingdom-sprite kingdom-sprite--mine" alt="" draggable={false} />
                <span className="kingdom-node__lvl">{n.level}</span>
                {n.isMine && n.accumulated > 0 && <span className="kingdom-node__stock">+{n.accumulated}</span>}
              </div>
            );
          })}

          {garrisons.map((g, i) => {
            const box = spriteBox(g.x, g.y, 1.0);
            return (
              <div key={`g-${i}`} className="kingdom-garrison" style={box}>
                <img src={ASSETS.troop} className="kingdom-sprite kingdom-sprite--troop" alt="" draggable={false} />
              </div>
            );
          })}

          {marches.map(m => {
            const c = isoCenter(m.x, m.y, mapSize, tileW, tileH);
            const sz = tileW * 0.75;
            return (
              <div
                key={`t-${m.id}`}
                className="kingdom-troop"
                style={{ left: c.x - sz / 2, top: c.y - sz / 2, width: sz, height: sz, zIndex: Math.round(m.x + m.y) + 50 }}
              >
                <img src={ASSETS.troop} className="kingdom-sprite kingdom-sprite--troop" alt="" draggable={false} />
                <span className="kingdom-troop__timer">{fmtTime(m.msLeft)}</span>
              </div>
            );
          })}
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

      <button type="button" className="kingdom-hud-btn kingdom-hud-btn--fit" onClick={fitWholeMap} title="Вся карта">🗺️</button>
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
