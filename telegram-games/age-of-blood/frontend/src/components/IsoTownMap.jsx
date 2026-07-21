import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import ResourceIcon from './ResourceIcon';
import { buildingUpgradeCostDisplay, castleUpgradeCostDisplay } from '../app/gameUiShared';
import './IsoTownMap.css';

const TOWN_BG = '/images/town/town-bg.webp';
const BG_W = 1280; // натуральная ширина town-bg (для aspect)
const BG_H = 854;

// Позиции — в ПРОЦЕНТАХ от размеров town-bg (x,y = центр спрайта, w = ширина спрайта).
// enter: куда ведёт «Войти». upgrade: kind 'castle' | { kind:'building', key }
export const ISO_TOWN_BUILDINGS = [
  { id: 'castle',    name: 'Замок',          nameKey: 'ui.homeNav.castle',        img: '/images/town/bld-castle.webp',    x: 15, y: 18, w: 22, enter: { tab: 'castle', subView: 'upgrades' }, upgrade: { kind: 'castle' } },
  { id: 'institute', name: 'Институт',       nameKey: 'ui.room.institute',        img: '/images/town/bld-institute.webp', x: 40, y: 20, w: 15, enter: { tab: 'castle', subView: 'institute' } },
  { id: 'altar',     name: 'Алтарь',         nameKey: 'ui.room.altar',            img: '/images/town/bld-altar.webp',     x: 58, y: 14, w: 14, enter: { tab: 'castle', subView: 'altar' } },
  { id: 'forge',     name: 'Кузница',        nameKey: 'ui.room.forge',            img: '/images/town/bld-forge.webp',     x: 14, y: 48, w: 15, enter: { tab: 'castle', subView: 'forge' }, upgrade: { kind: 'building', key: 'kuznitsa' } },
  { id: 'shop',      name: 'Магазин',        nameKey: 'ui.room.shop',             img: '/images/town/bld-shop.webp',      x: 38, y: 46, w: 14, enter: { tab: 'shop' } },
  { id: 'market',    name: 'Рынок',          nameKey: 'ui.room.market',           img: '/images/town/bld-market.webp',    x: 62, y: 52, w: 17, enter: { tab: 'market' } },
  { id: 'sawmill',   name: 'Лесопилка',      nameKey: 'ui.upgradeName.sawmill',   img: '/images/town/bld-sawmill.webp',   x: 86, y: 48, w: 14, enter: { tab: 'castle', subView: 'upgrades' }, upgrade: { kind: 'building', key: 'sawmill' } },
  { id: 'iron_mine', name: 'Железный рудник', nameKey: 'ui.upgradeName.iron_mine', img: '/images/town/bld-iron_mine.webp', x: 16, y: 82, w: 15, enter: { tab: 'castle', subView: 'upgrades' }, upgrade: { kind: 'building', key: 'iron_mine' } },
  { id: 'quarry',    name: 'Каменоломня',    nameKey: 'ui.upgradeName.quarry',    img: '/images/town/bld-quarry.webp',    x: 46, y: 82, w: 15, enter: { tab: 'castle', subView: 'upgrades' }, upgrade: { kind: 'building', key: 'quarry' } },
  { id: 'gold_mine', name: 'Золотой прииск', nameKey: 'ui.upgradeName.gold_mine', img: '/images/town/bld-gold_mine.webp', x: 76, y: 84, w: 16, enter: { tab: 'castle', subView: 'upgrades' }, upgrade: { kind: 'building', key: 'gold_mine' } },
];

// Пустые участки под будущие здания — ненавязчивые, маленький маркер
export const ISO_TOWN_EMPTY_PLOTS = [
  { id: 'plot_1', x: 30, y: 66, w: 7 },
  { id: 'plot_2', x: 56, y: 34, w: 7 },
  { id: 'plot_3', x: 90, y: 70, w: 6 },
];

const RESOURCE_BY_BUILDING = {
  kuznitsa: 'wood', sawmill: 'gold', quarry: 'wood', iron_mine: 'stone', gold_mine: 'wood',
};

export default function IsoTownMap({ user, userId, resources, onNavigate, onNavigateTo, onUserUpdate }) {
  const { t } = useI18n();
  const viewportRef = useRef(null);
  const canvasRef = useRef(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [canvasSize, setCanvasSize] = useState({ w: 0, h: 0 });
  const [selected, setSelected] = useState(null); // { kind:'bld'|'plot', data }
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [upgradeError, setUpgradeError] = useState('');
  const dragRef = useRef(null);
  const movedRef = useRef(false);

  // Размер канваса: покрываем вьюпорт с запасом ~18% для прокрутки
  useEffect(() => {
    const measure = () => {
      const vp = viewportRef.current;
      if (!vp) return;
      const scale = Math.max(vp.clientWidth / BG_W, vp.clientHeight / BG_H) * 1.18;
      setCanvasSize({ w: Math.round(BG_W * scale), h: Math.round(BG_H * scale) });
      setOffset((o) => clampOffset(o.x, o.y, vp, { w: Math.round(BG_W * scale), h: Math.round(BG_H * scale) }));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  function clampOffset(nx, ny, vp = viewportRef.current, size = canvasSize) {
    if (!vp || !size.w) return { x: 0, y: 0 };
    const maxX = Math.max(0, size.w - vp.clientWidth);
    const maxY = Math.max(0, size.h - vp.clientHeight);
    return {
      x: Math.min(0, Math.max(-maxX, nx)),
      y: Math.min(0, Math.max(-maxY, ny)),
    };
  }

  // Стартовый вид: по горизонтали центр, по вертикали — от верхнего края,
  // чтобы верхний ряд зданий был виден и кликабелен без панорамы
  useEffect(() => {
    if (canvasSize.w && offset.x === 0 && offset.y === 0) {
      const vp = viewportRef.current;
      if (vp) setOffset(clampOffset(-(canvasSize.w - vp.clientWidth) / 2, 0));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasSize.w]);

  const onPointerDown = (e) => {
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: offset.x, oy: offset.y };
    movedRef.current = false;
    // Захват указателя только для пустой области: если захватить pointer над
    // зданием, click ретarget'ится на вьюпорт и кнопка не получает onClick.
    if (!e.target.closest?.('.iso-town__bld, .iso-town__plot, .iso-town__popup')) {
      viewportRef.current?.setPointerCapture?.(e.pointerId);
    }
  };
  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (Math.abs(dx) + Math.abs(dy) > 8) movedRef.current = true;
    if (movedRef.current) setOffset(clampOffset(d.ox + dx, d.oy + dy));
  };
  const onPointerUp = () => {
    dragRef.current = null;
    // сбрасываем moved на следующий тик — клик-тap успевает проверить флаг
    setTimeout(() => { movedRef.current = false; }, 0);
  };

  const openBuilding = (b) => {
    if (movedRef.current) return;
    setUpgradeError('');
    setSelected({ kind: 'bld', data: b });
  };
  const openPlot = (p) => {
    if (movedRef.current) return;
    setSelected({ kind: 'plot', data: p });
  };
  const closePopup = useCallback(() => { setSelected(null); setUpgradeError(''); }, []);

  const buildingLevel = (b) => {
    if (!b.upgrade) return null;
    if (b.upgrade.kind === 'castle') return user?.castleLevel || 1;
    return user?.buildings?.[b.upgrade.key]?.level || 1;
  };
  const upgradeCost = (b) => {
    if (!b.upgrade) return null;
    const lvl = buildingLevel(b);
    return b.upgrade.kind === 'castle'
      ? castleUpgradeCostDisplay(lvl)
      : buildingUpgradeCostDisplay(lvl, b.upgrade.key);
  };
  const upgradeResource = (b) => (b.upgrade?.kind === 'castle' ? 'gold' : RESOURCE_BY_BUILDING[b.upgrade?.key] || 'gold');

  const handleEnter = (b) => {
    closePopup();
    if (b.enter?.subView) onNavigateTo(b.enter.tab, b.enter.subView);
    else onNavigate(b.enter.tab);
  };

  const handleUpgrade = async (b) => {
    if (!b.upgrade || upgradeBusy) return;
    setUpgradeBusy(true);
    setUpgradeError('');
    try {
      const data = b.upgrade.kind === 'castle'
        ? await api('/api/castle/upgrade', { userId })
        : await api('/api/building/upgrade', { userId, building: b.upgrade.key });
      if (data?.user) onUserUpdate(data.user);
      closePopup();
    } catch (e) {
      setUpgradeError(e?.message || t('common.error'));
    } finally {
      setUpgradeBusy(false);
    }
  };

  const queueBusy = !!user?.constructionQueue;
  const selBld = selected?.kind === 'bld' ? selected.data : null;

  return (
    <div
      className="iso-town"
      ref={viewportRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-testid="iso-town-map"
    >
      <div
        className="iso-town__canvas"
        ref={canvasRef}
        style={{
          width: canvasSize.w || '118%',
          height: canvasSize.h || '118%',
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
        }}
      >
        <img className="iso-town__bg" src={TOWN_BG} alt="" draggable={false} />
        {ISO_TOWN_BUILDINGS.map((b) => (
          <button
            key={b.id}
            type="button"
            className={`iso-town__bld${selBld?.id === b.id ? ' iso-town__bld--active' : ''}`}
            style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%` }}
            onClick={() => openBuilding(b)}
            aria-label={t(b.nameKey) !== b.nameKey ? t(b.nameKey) : b.name}
          >
            <img src={b.img} alt="" draggable={false} loading="lazy" />
            <span className="iso-town__bld-label">
              {t(b.nameKey) !== b.nameKey ? t(b.nameKey) : b.name}
              {buildingLevel(b) != null && <em> · {buildingLevel(b)}</em>}
            </span>
          </button>
        ))}
        {ISO_TOWN_EMPTY_PLOTS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="iso-town__plot"
            style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.w}%` }}
            onClick={() => openPlot(p)}
            aria-label={t('isoTown.emptyPlot')}
          >
            <span className="iso-town__plot-mark">+</span>
          </button>
        ))}
      </div>

      {selected && (
        <div className="iso-town__popup-backdrop" onClick={closePopup}>
          <div
            className="iso-town__popup"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            {selected.kind === 'plot' ? (
              <>
                <p className="iso-town__popup-title">{t('isoTown.emptyPlot')}</p>
                <p className="iso-town__popup-hint">{t('isoTown.emptyPlotHint')}</p>
              </>
            ) : (
              <>
                <p className="iso-town__popup-title">
                  {t(selBld.nameKey) !== selBld.nameKey ? t(selBld.nameKey) : selBld.name}
                  {buildingLevel(selBld) != null && <span className="iso-town__popup-lvl"> · {t('common.lvlShort', { n: buildingLevel(selBld) })}</span>}
                </p>
                <div className="iso-town__popup-actions">
                  <button type="button" className="iso-town__btn iso-town__btn--enter" onClick={() => handleEnter(selBld)}>
                    {t('isoTown.enter')}
                  </button>
                  {selBld.upgrade && (
                    <button
                      type="button"
                      className="iso-town__btn iso-town__btn--upgrade"
                      disabled={upgradeBusy || queueBusy}
                      onClick={() => handleUpgrade(selBld)}
                    >
                      {t('isoTown.upgrade')} · {upgradeCost(selBld)} <ResourceIcon type={upgradeResource(selBld)} size="xs" />
                    </button>
                  )}
                </div>
                {queueBusy && selBld.upgrade && (
                  <p className="iso-town__popup-hint">{t('isoTown.queueBusy')}</p>
                )}
                {upgradeError && <p className="iso-town__popup-error">{upgradeError}</p>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
