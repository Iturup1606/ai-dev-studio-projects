import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useI18n } from '../i18n';
import { useConfirm } from './ConfirmDialog';
import { api } from '../utils/api.js';
import { speedupCostFor } from '../app/gameUiShared';
import ResourceIcon from './ResourceIcon';
import SoonModal from './SoonModal';
import './IsoTownMap.css';

// Ручная расстановка хранится ОТДЕЛЬНО для телефона и ПК: комплекты разные,
// общий ключ портил бы уже готовую вертикальную раскладку.

// Два комплекта арта: вертикальный (телефон) и горизонтальный (ПК). На широком
// экране вертикальная карта обрезалась почти наполовину, поэтому при альбомной
// ориентации берём ПК-фон, ПК-спрайты и ПК-координаты из того же пака.
const MOBILE_SET = { bg: '/images/town/town-bg.webp', w: 1440, h: 2560, prefix: '' };
const PC_SET = { bg: '/images/town/pc-town-bg.webp', w: 2560, h: 1440, prefix: 'pc-' };

// Координаты ПК-схемы (холст 1672×941 из инструкции), в процентах.
const PC_COORDS = {
  'castle': {
    'x': 40.68,
    'y': 18.72,
    'w': 18
  },
  'institute': {
    'x': 49.37,
    'y': 39.13,
    'w': 9.6
  },
  'altar': {
    'x': 55.58,
    'y': 21.08,
    'w': 8
  },
  'forge': {
    'x': 62.67,
    'y': 35.98,
    'w': 8.8
  },
  'shop': {
    'x': 45.35,
    'y': 61.89,
    'w': 8
  },
  'market': {
    'x': 56.88,
    'y': 53.1,
    'w': 12,
    'rot': -6
  },
  'sawmill': {
    'x': 82.54,
    'y': 66,
    'w': 10.4
  },
  'iron_mine': {
    'x': 66.12,
    'y': 78.97,
    'w': 9.6
  },
  'quarry': {
    'x': 17.05,
    'y': 66.43,
    'w': 10.4
  },
  'gold_mine': {
    'x': 30.94,
    'y': 78.02,
    'w': 9.6
  },
  'arena': {
    'x': 36.68,
    'y': 38.77,
    'w': 11.2
  }
};

function usePcLayout() {
  const [pc, setPc] = React.useState(
    () => typeof window !== 'undefined' && window.innerWidth > window.innerHeight && window.innerWidth >= 900,
  );
  React.useEffect(() => {
    const on = () => setPc(window.innerWidth > window.innerHeight && window.innerWidth >= 900);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return pc;
}

// Позиции — в ПРОЦЕНТАХ от размеров town-bg (x,y = центр спрайта, w = ширина спрайта).
// enter: куда ведёт «Войти». upgrade: kind 'castle' | { kind:'building', key }
export const ISO_TOWN_BUILDINGS = [
  { id: 'castle',    name: 'Замок',          nameKey: 'ui.homeNav.castle',        img: '/images/town/bld-castle.webp',    x: 27.5, y: 23.43, w: 38, flip: true, enter: { tab: 'castle', subView: 'display' }, upgrade: { kind: 'castle' } },
  // 1.9.72 (решение владельца): вход в Институт закрыт — по нажатию «Скоро».
  // Здание остаётся на карте и улучшается как прежде; закрыт именно ПЕРЕХОД,
  // который вёл на список улучшений зданий.
  { id: 'institute', name: 'Институт',       nameKey: 'ui.room.institute',        img: '/images/town/bld-institute.webp', x: 51.52, y: 40.67, w: 17, enter: { tab: 'castle', subView: 'upgrades' }, soon: true, upgrade: { kind: 'building', key: 'akademiya' } },
  { id: 'altar',     name: 'Алтарь',         nameKey: 'ui.room.altar',            img: '/images/town/bld-altar.webp',     x: 81.56, y: 32.15, w: 17, enter: { tab: 'castle', subView: 'altar' } },
  { id: 'forge',     name: 'Кузница',        nameKey: 'ui.room.forge',            img: '/images/town/bld-forge.webp',     x: 82.76, y: 44.9, w: 18, enter: { tab: 'castle', subView: 'forge' }, upgrade: { kind: 'building', key: 'kuznitsa' } },
  { id: 'shop',      name: 'Магазин',        nameKey: 'ui.room.shop',             img: '/images/town/bld-shop.webp',      x: 26.68, y: 51.46, w: 17, enter: { tab: 'shop' }, upgrade: { kind: 'building', key: 'shop' } },
  { id: 'market',    name: 'Рынок',          nameKey: 'ui.room.market',           img: '/images/town/bld-market.webp',    x: 59.28, y: 56.69, w: 24, enter: { tab: 'market' }, upgrade: { kind: 'building', key: 'market' } },
  { id: 'sawmill',   name: 'Лесопилка',      nameKey: 'ui.upgradeName.sawmill',   img: '/images/town/bld-sawmill.webp',   x: 82.89, y: 77.14, w: 21, upgrade: { kind: 'building', key: 'sawmill' } },
  { id: 'iron_mine', name: 'Железный рудник', nameKey: 'ui.upgradeName.iron_mine', img: '/images/town/bld-iron_mine.webp', x: 72.73, y: 63.7, w: 20, upgrade: { kind: 'building', key: 'iron_mine' } },
  { id: 'quarry',    name: 'Каменоломня',    nameKey: 'ui.upgradeName.quarry',    img: '/images/town/bld-quarry.webp',    x: 28.39, y: 63.84, w: 21, upgrade: { kind: 'building', key: 'quarry' } },
  { id: 'gold_mine', name: 'Золотой прииск', nameKey: 'ui.upgradeName.gold_mine', img: '/images/town/bld-gold_mine.webp', x: 19.28, y: 78.54, w: 20, upgrade: { kind: 'building', key: 'gold_mine' } },
  { id: 'arena',     name: 'Арена',          nameKey: 'ui.upgradeName.arena',     img: '/images/town/bld-arena.webp',    x: 18.73, y: 38.92, w: 22, enter: { tab: 'battle' }, upgrade: { kind: 'building', key: 'arena' } },
];

// Пустые участки под будущие здания — ненавязчивые, маленький маркер
// Свободные площадки 12 и 13 из инструкции пака есть на карте, но маркеры
// «+» на них не рисуем — пустая земля выглядит частью сцены. Вернуть
// можно, добавив сюда записи { id, x, y, w }.
export const ISO_TOWN_EMPTY_PLOTS = [];

// Короткая цена на круглой кнопке: 12000 → «12K».
function fmtShort(n) {
  const v = Number(n) || 0;
  if (v >= 1000000) return `${(v / 1000000).toFixed(1).replace('.0', '')}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1).replace('.0', '')}K`;
  return String(v);
}

function fmtEta(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), ss = sec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(ss)}` : `${m}:${pad(ss)}`;
}

/**
 * Одно здание на карте, вынесено и обёрнуто в React.memo (перф-фикс «карта
 * дёргается при драге»): раньше все 11 зданий были инлайн-JSX внутри одного
 * .map() в IsoTownMap, и любой ре-рендер карты — включая секундный тик
 * таймеров стройки — пересчитывал и сверял DOM всех 11 кнопок разом, даже
 * если реально изменилось только одно строящееся здание. Memo пропускает
 * здание, чьи примитивные пропсы не изменились; b (объект) стабилен между
 * рендерами — ISO_TOWN_BUILDINGS мемоизирован по isPc.
 */
const IsoTownBuildingItem = React.memo(function IsoTownBuildingItem({
  b, active, levelLabel, isBuilding, buildLeft, buildDuration, label, ariaLabel, onOpen, onSpeedup,
}) {
  const pct = isBuilding && buildDuration
    ? Math.min(100, Math.max(2, 100 - (buildLeft / buildDuration) * 100))
    : 40;
  return (
    <button
      type="button"
      className={`iso-town__bld${active ? ' iso-town__bld--active' : ''}${isBuilding ? ' iso-town__bld--building' : ''}`}
      data-bid={b.id}
      // Порядок наложения по ГЛУБИНЕ: чем ниже здание на карте, тем оно
      // ближе к зрителю и тем выше слой. Без этого порядок задавался
      // положением в массиве, и подпись арены уходила ПОД замок —
      // замок стоит выше по карте, но в разметке идёт первым.
      style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, zIndex: Math.round(b.y * 10) }}
      onClick={(e) => onOpen(b, e)}
      aria-label={ariaLabel}
    >
      <img src={b.img} alt="" draggable={false} loading="lazy"
        style={(b.rot || b.flip)
          ? { transform: `${b.flip ? 'scaleX(-1) ' : ''}rotate(${b.rot || 0}deg)` }
          : undefined} />
      <span className="iso-town__bld-label">
        {label}
        {levelLabel != null && <em>{levelLabel}</em>}
      </span>
      {isBuilding && (
        <span
          className="iso-town__bld-build"
          role="button"
          onClick={(e) => { e.stopPropagation(); onSpeedup(b); }}
        >
          <span className="iso-town__bld-build-bar"><i style={{ width: `${pct}%` }} /></span>
          <span className="iso-town__bld-build-eta">⬆ {fmtEta(buildLeft)}</span>
        </span>
      )}
    </button>
  );
});

// Подсказка новичку — что даёт здание. Тексты в локалях: isoTown.info.<id>.

// Позиция карточки у здания: под основанием, а если снизу не помещается —
// над крышей. По горизонтали прижимаем к краям вьюпорта.
const POPUP_H = 62;
const POPUP_HALF = 95; // половина максимальной ширины ряда (3 кнопки + отступы)
function popupAnchorStyle(anchor, vp) {
  const vw = vp?.clientWidth || 360;
  const vh = vp?.clientHeight || 640;
  // Центрируем ряд СРЕДСТВАМИ CSS (translateX(-50%)): ширина зависит от того,
  // сколько кнопок у здания, и считать её в JS — гарантированный промах.
  const left = Math.max(POPUP_HALF + 8, Math.min(vw - POPUP_HALF - 8, anchor.x));
  const below = anchor.bottom + 8;
  const top = below + POPUP_H <= vh - 8 ? below : Math.max(8, anchor.top - POPUP_H - 8);
  return { left, top };
}

export default function IsoTownMap({ user, userId, resources, buildingUpgrades, onNavigate, onNavigateTo, onUserUpdate }) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [soonTitle, setSoonTitle] = useState(null);

  // ── Стройка (1.4.9): тикер раз в секунду, чтобы таймеры над зданиями шли ──
  const [, setBuildTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setBuildTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  // Очередь этого здания: castle — по типу, остальные — по ключу постройки.
  const queueFor = (b) => {
    // Третья очередь равноправна: без неё стройка купленного строителя не
    // показывала таймер на здании и её нельзя было ускорить (2.0.9).
    const queues = [user?.constructionQueue, user?.constructionQueue2, user?.constructionQueue3].filter(Boolean);
    if (b.upgrade?.kind === 'castle') return queues.find((q) => q.type === 'castle') || null;
    const key = b.upgrade?.key;
    return key ? queues.find((q) => q.type === 'building' && q.key === key) || null : null;
  };
  const [speedupFor, setSpeedupFor] = useState(null); // объект здания при открытом попапе ускорения
  // 2.0.27: гейт от второго нажатия и текст отказа — раньше ошибка глоталась
  // молча, и игрок жал ещё раз, считая, что первое нажатие не прошло.
  const [speedupBusy, setSpeedupBusy] = useState(false);
  const [speedupError, setSpeedupError] = useState('');
  const isPc = usePcLayout();
  const SET = isPc ? PC_SET : MOBILE_SET;
  const BG_W = SET.w;
  const BG_H = SET.h;
  const viewportRef = useRef(null);
  const canvasRef = useRef(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [canvasSize, setCanvasSize] = useState({ w: 0, h: 0 });
  const [selected, setSelected] = useState(null); // { kind:'bld'|'plot', data }
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [upgradeError, setUpgradeError] = useState('');
  const [infoFor, setInfoFor] = useState(null);
  // Режим правки: перетаскивание и поворот зданий прямо на карте.
  // Обе раскладки — телефонная и ПК — окончательно вписаны в код
  // (ISO_TOWN_BUILDINGS и PC_COORDS), ручная правка на карте больше не нужна.
  const buildings = useMemo(
    () => ISO_TOWN_BUILDINGS.map((b) => {
      const pc = isPc ? PC_COORDS[b.id] : null;
      return pc
        ? { ...b, ...pc, img: b.img.replace('/bld-', `/${PC_SET.prefix}bld-`) }
        : b;
    }),
    [isPc],
  );

  const dragRef = useRef(null);
  const movedRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  // Перф-фикс «карта дёргается при драге»: раньше onPointerMove звал
  // setOffset на КАЖДОЕ pointermove-событие — это синхронный ре-рендер
  // всего дерева карты (11 зданий, i18n, очереди стройки) внутри самого
  // обработчика события, на среднем Android не укладывается в 16мс кадра.
  // Теперь во время драга transform пишется напрямую в DOM канваса (мимо
  // React), не чаще раза за кадр через rAF; в стейт финальная позиция
  // коммитится один раз — на pointerup/cancel.
  const rafRef = useRef(null);
  const pendingOffsetRef = useRef(null);
  useEffect(() => () => { if (rafRef.current != null) cancelAnimationFrame(rafRef.current); }, []);

  // Размер канваса: покрываем вьюпорт с запасом ~10% для прокрутки.
  // Больший запас раздувает GPU-слой и провоцирует глитчи тайлов на iPhone.
  useEffect(() => {
    const measure = () => {
      const vp = viewportRef.current;
      if (!vp) return;
      // 1.5: запас прокрутки больше — алтарь можно вывести из-под панелей
      // пасса/отряда, карта уходит «чуть за ворота» сверху/справа/снизу.
      const scale = Math.max(vp.clientWidth / BG_W, vp.clientHeight / BG_H) * 1.3;
      setCanvasSize({ w: Math.round(BG_W * scale), h: Math.round(BG_H * scale) });
      setOffset((o) => clampOffset(o.x, o.y, vp, { w: Math.round(BG_W * scale), h: Math.round(BG_H * scale) }));
    };
    measure();
    window.addEventListener('resize', measure);
    // Мобильные браузеры меняют видимую область (прячут/показывают строку
    // адреса) без window.resize — подписываемся и на visualViewport, иначе
    // clamp считается по устаревшей высоте и край карты может оголиться.
    const vv = window.visualViewport;
    vv?.addEventListener('resize', measure);
    vv?.addEventListener('scroll', measure);
    return () => {
      window.removeEventListener('resize', measure);
      vv?.removeEventListener('resize', measure);
      vv?.removeEventListener('scroll', measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPc]);

  function clampOffset(nx, ny, vp = viewportRef.current, size = canvasSize) {
    if (!vp || !size.w) return { x: 0, y: 0 };
    // Вертикальный оверскролл «чуть за ворота» (1.5.7): сверху/снизу зазор
    // прячется за HUD ресурсов и нижней навигацией, чёрного фона не видно.
    // По горизонтали оверскролл НЕ даём — иначе по бокам оголялась бы тёмная
    // подложка .iso-town (жалоба «чёрный фон по бокам»). Карта шире вьюпорта и
    // так покрывает края вплотную.
    const padY = Math.min(Math.round(vp.clientHeight * 0.12), 110);
    const maxX = Math.max(0, size.w - vp.clientWidth);
    const maxY = Math.max(0, size.h - vp.clientHeight);
    return {
      x: Math.min(0, Math.max(-maxX, nx)),
      y: Math.min(padY, Math.max(-maxY - padY, ny)),
    };
  }

  // Стартовый вид (1.6): центрируем камеру на центр города по обеим осям —
  // раньше карта прижималась к верхнему краю и нижний ряд зданий с подписями
  // уходил за экран. Если при центровке центр здания попадает под фиксированный
  // UI хаба (кошелёк, плавающие кнопки, панели), сдвигаем камеру по вертикали
  // на минимально нужную величину, чтобы здание осталось тапабельным.
  useEffect(() => {
    if (!(canvasSize.w && offset.x === 0 && offset.y === 0)) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const ox = -(canvasSize.w - vp.clientWidth) / 2;
    const oy = -(canvasSize.h - vp.clientHeight) / 2;
    const blockers = [...document.querySelectorAll(
      '.castle-hub__side-left, .castle-hub__float-wrap, .castle-hub__top, .castle-hub__squad-panel, .castle-hub__season-pass, .bottom-nav',
    )].map((el) => el.getBoundingClientRect());
    let dy = 0;
    for (const b of vp.querySelectorAll('.iso-town__bld')) {
      const r = b.getBoundingClientRect(); // сейчас трансформ (0,0) — целевой = сдвиг на (ox, oy)
      const cx = r.left + r.width / 2 + ox;
      const cy = r.top + r.height / 2 + oy;
      if (cx < 0 || cy < 0 || cx > vp.clientWidth || cy > vp.clientHeight) continue;
      for (const br of blockers) {
        if (cx < br.left || cx > br.right || cy < br.top || cy > br.bottom) continue;
        // Перекрытие в нижней половине экрана — уходим вверх, в верхней — вниз.
        const shift = br.top > vp.clientHeight / 2 ? br.top - 8 - cy : br.bottom + 8 - cy;
        if (Math.abs(shift) > Math.abs(dy)) dy = shift;
      }
    }
    setOffset(clampOffset(ox, oy + dy));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasSize.w]);

  const onPointerDown = (e) => {
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: offset.x, oy: offset.y };
    movedRef.current = false;
    setDragging(true);
    // Захват указателя только для пустой области: если захватить pointer над
    // зданием, click ретarget'ится на вьюпорт и кнопка не получает onClick.
    if (!e.target.closest?.('.iso-town__bld, .iso-town__plot, .iso-town__popup, .iso-town__actions, .iso-town__info-backdrop')) {
      viewportRef.current?.setPointerCapture?.(e.pointerId);
    }
  };
  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (Math.abs(dx) + Math.abs(dy) > 8) movedRef.current = true;
    if (!movedRef.current) return;
    pendingOffsetRef.current = clampOffset(d.ox + dx, d.oy + dy);
    if (rafRef.current == null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const next = pendingOffsetRef.current;
        if (next && canvasRef.current) {
          canvasRef.current.style.transform = `translate(${next.x}px, ${next.y}px)`;
        }
      });
    }
  };
  const onPointerUp = () => {
    dragRef.current = null;
    setDragging(false);
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    // Финальную позицию коммитим в React-стейт один раз здесь — во время
    // самого драга transform шёл в обход стейта (см. onPointerMove).
    if (pendingOffsetRef.current) {
      setOffset(pendingOffsetRef.current);
      pendingOffsetRef.current = null;
    }
    // сбрасываем moved на следующий тик — клик-тap успевает проверить флаг
    setTimeout(() => { movedRef.current = false; }, 0);
  };

  // Тап по пустому месту карты — карточка исчезает. По зданию/карточке —
  // обрабатывают их собственные onClick (переключение на другое здание).
  const onMapClick = (e) => {
    if (movedRef.current) return;
    if (e.target.closest?.('.iso-town__bld, .iso-town__plot, .iso-town__popup, .iso-town__actions, .iso-town__info-backdrop')) return;
    closePopup();
  };

  // useCallback: пропс для React.memo(IsoTownBuildingItem) — без стабильной
  // ссылки memo бесполезен, любой ре-рендер карты снова пересоздавал бы
  // обработчик и заставлял все 11 зданий сверяться заново.
  const openBuilding = useCallback((b, e) => {
    if (movedRef.current) return;
    setUpgradeError('');
    // Карточка открывается у самого здания, а не листом снизу: запоминаем
    // прямоугольник кнопки относительно вьюпорта карты.
    const vp = viewportRef.current?.getBoundingClientRect();
    const r = e?.currentTarget?.getBoundingClientRect();
    const anchor = vp && r
      ? { x: r.left + r.width / 2 - vp.left, top: r.top - vp.top, bottom: r.bottom - vp.top }
      : null;
    setSelected({ kind: 'bld', data: b, anchor });
  }, []);
  const handleSpeedupClick = useCallback((b) => { setSpeedupFor(b); }, []);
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
  const maxLevel = (b) => (user?.townBuildings || []).find((x) => x.id === b.id)?.maxLevel || 20;
  // Здания карты не поднимаются выше уровня Замка ×4: у капа показываем не
  // «улучшить», а подсказку с нужным уровнем Замка (иначе клик молча падал).
  const castleCapLevel = Math.max(1, user?.castleLevel || 1) * 4;
  const atCastleCap = (b) => b.upgrade?.kind === 'building' && buildingLevel(b) >= castleCapLevel;
  const neededCastleFor = (b) => Math.ceil((buildingLevel(b) + 1) / 4);
  // Цена и очки приходят с сервера (user.townBuildings): считать их на клиенте
  // заново — верный способ разойтись с бэкендом после правки баланса.
  const townInfo = (b) => (user?.townBuildings || []).find((x) => x.id === b.id) || null;
  const upgradeCost = (b) => townInfo(b)?.nextCost || null;
  const upgradeGain = (b) => townInfo(b)?.nextProsperity || 0;

  const handleEnter = (b) => {
    closePopup();
    // Закрытое здание никуда не ведёт — показываем «Скоро» тем же окном, что и
    // остальные недоступные разделы игры.
    if (b.soon) { setSoonTitle(b.nameKey ? t(b.nameKey) : b.name); return; }
    if (b.enter?.subView) onNavigateTo(b.enter.tab, b.enter.subView);
    else onNavigate(b.enter.tab);
  };

  const handleUpgrade = async (b) => {
    if (!b.upgrade || upgradeBusy) return;
    // Подтверждение апгрейда: время стройки + цена мгновенной достройки.
    //
    // 1.9.50: длительность берём У СЕРВЕРА (user.buildingUpgrades). Здесь жила
    // своя копия формулы — 60 × 1.35^(ур−1) — и она отстала от игры: на
    // лесопилке 12 уровня окно обещало 27м 9с, а стройка шла 3ч 56м. Ровно та
    // же болезнь, что была у бонусов замка и цены ускорения: второй
    // реализации формулы быть не должно.
    const srvKey = b.upgrade.kind === 'castle' ? null : b.upgrade.key;
    const srvDur = srvKey ? buildingUpgrades?.[srvKey]?.durationSec : user?.castleUpgrade?.durationSec;
    const dur = Number.isFinite(Number(srvDur)) && Number(srvDur) > 0 ? Math.round(Number(srvDur)) : null;
    // 1.9.82: запасной расчёт УБРАН. Он был «60 × 1.35^(ур−1)» и жил тут как
    // подстраховка на случай, если сервер не прислал длительность. Ровно он и
    // сработал для замка (сервер поле не слал вовсе): окно обещало 1ч 40м при
    // настоящих 11ч 36м. Приблизительное число, поданное как точное, хуже
    // отсутствующего — если сервер не ответил, честнее не называть срок.
    const time = dur == null ? null : (() => {
      const h = Math.floor(dur / 3600); const m = Math.floor((dur % 3600) / 60); const s = dur % 60;
      return h > 0 ? `${h}${t('common.hShort')} ${m}${t('common.mShort')}`
        : m > 0 ? `${m}${t('common.mShort')} ${s}${t('common.sShort')}` : `${s}${t('common.sShort')}`;
    })();
    const okConfirm = await confirm({
      title: t('confirm.buildUpgradeTitle'),
      message: time == null
        ? t('confirm.buildUpgradeMapMsgNoTime', { name: b.nameKey ? t(b.nameKey) : b.name })
        : t('confirm.buildUpgradeMapMsg', {
          // Цена мгновенной достройки — speedupCostFor (зеркало backend
          // economy.speedupCost). Здесь стояла линейная «1💎/10с, минимум 10» —
          // она отстала от сервера на две переработки и врала в разы (2.0.28).
          name: b.nameKey ? t(b.nameKey) : b.name, time, speedup: speedupCostFor(dur),
        }),
      confirmLabel: t('confirm.buildUpgradeOk'),
    });
    if (!okConfirm) return;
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

  /**
   * Занято, только когда заняты ВСЕ открытые слоты (2.0.9, баг «купил третьего
   * строителя, но не даёт строить»). Здесь стояла жёсткая проверка двух
   * очередей, и у игрока с купленным третьим слотом кнопка улучшения гасла,
   * хотя строитель стоял без дела.
   *
   * Сколько слотов открыто, знает сервер (constructionSlotsMax) — считать это
   * на клиенте нельзя: условие завязано на уровень замка и покупку.
   */
  const openSlots = user?.constructionSlotsMax || 1;
  const busySlots = [user?.constructionQueue, user?.constructionQueue2, user?.constructionQueue3]
    .filter(Boolean).length;
  const queueBusy = busySlots >= openSlots;
  const selBld = selected?.kind === 'bld' ? selected.data : null;

  return (
    <div
      className="iso-town"
      ref={viewportRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={onMapClick}
      data-testid="iso-town-map"
    >
      <div
        className={`iso-town__canvas${dragging ? ' iso-town__canvas--drag' : ''}`}
        ref={canvasRef}
        style={{
          width: canvasSize.w || '110%',
          height: canvasSize.h || '110%',
          // translate без 3d: не форсируем постоянный GPU-слой (глитчи тайлов на iPhone).
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
      >
        <img className="iso-town__bg" src={SET.bg} alt="" draggable={false} />
        {buildings.map((b) => {
          const buildQ = queueFor(b);
          const buildLeft = buildQ?.finishAt ? buildQ.finishAt - Date.now() : 0;
          const isBuilding = buildLeft > 0;
          const level = buildingLevel(b);
          const label = t(b.nameKey) !== b.nameKey ? t(b.nameKey) : b.name;
          return (
            <IsoTownBuildingItem
              key={b.id}
              b={b}
              active={selBld?.id === b.id}
              levelLabel={level != null ? t('common.lvlShort', { n: level }) : null}
              isBuilding={isBuilding}
              buildLeft={buildLeft}
              buildDuration={buildQ?.duration ? buildQ.duration * 1000 : null}
              label={label}
              ariaLabel={label}
              onOpen={openBuilding}
              onSpeedup={handleSpeedupClick}
            />
          );
        })}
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

      {selected && selBld && (
          <div
            className="iso-town__actions"
            style={selected.anchor ? popupAnchorStyle(selected.anchor, viewportRef.current) : undefined}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={t(selBld.nameKey) !== selBld.nameKey ? t(selBld.nameKey) : selBld.name}
          >
            <button
              type="button"
              className="iso-town__act iso-town__act--info"
              onClick={() => setInfoFor(selBld)}
              aria-label={t('isoTown.info.button')}
            >
              <span aria-hidden>i</span>
            </button>

            {selBld.upgrade && buildingLevel(selBld) < maxLevel(selBld) && !atCastleCap(selBld) && (
              <button
                type="button"
                className="iso-town__act iso-town__act--upgrade"
                disabled={upgradeBusy || queueBusy}
                onClick={() => handleUpgrade(selBld)}
                aria-label={t('isoTown.upgrade')}
              >
                <span className="iso-town__act-arrow" aria-hidden>▲</span>
                <span className="iso-town__act-gain">+{fmtShort(upgradeGain(selBld))}</span>
              </button>
            )}

            {/* У капа по Замку — вместо «улучшить» кнопка «Нужен Замок N ур.» */}
            {selBld.upgrade && buildingLevel(selBld) < maxLevel(selBld) && atCastleCap(selBld) && (
              <button
                type="button"
                className="iso-town__act iso-town__act--castlelock"
                onClick={() => { closePopup(); onNavigateTo('castle', 'display'); }}
                aria-label={t('isoTown.castleGate', { n: neededCastleFor(selBld) })}
                title={t('isoTown.castleGate', { n: neededCastleFor(selBld) })}
              >
                <span aria-hidden>🏰</span>
                <span className="iso-town__act-gain">{t('common.lvlShort', { n: neededCastleFor(selBld) })}</span>
              </button>
            )}

            {selBld.enter && (
              <button
                type="button"
                className="iso-town__act iso-town__act--enter"
                onClick={() => handleEnter(selBld)}
                aria-label={t('isoTown.enter')}
              >
                <span aria-hidden>➜</span>
              </button>
            )}

            {selBld.upgrade && !atCastleCap(selBld) && upgradeCost(selBld) && (
              <span className="iso-town__act-price">
                {Object.entries(upgradeCost(selBld)).map(([res, amount]) => (
                  <span key={res} className={(user?.resources?.[res] || 0) >= amount ? '' : 'is-poor'}>
                    <ResourceIcon type={res} size="xs" />{fmtShort(amount)}
                  </span>
                ))}
              </span>
            )}
            {selBld.upgrade && buildingLevel(selBld) < maxLevel(selBld) && atCastleCap(selBld) && (
              <span className="iso-town__act-hint">{t('isoTown.castleGate', { n: neededCastleFor(selBld) })}</span>
            )}
            {upgradeError && <span className="iso-town__act-hint iso-town__act-hint--err">{upgradeError}</span>}
          </div>
      )}

      {speedupFor && (() => {
        const q = queueFor(speedupFor);
        if (!q?.finishAt || q.finishAt <= Date.now()) { setSpeedupFor(null); return null; }
        const leftSec = Math.max(1, Math.ceil((q.finishAt - Date.now()) / 1000));
        // Цена ускорения — speedupCostFor из app/gameUiShared, единственная
        // клиентская копия серверной формулы. Своя inline-копия здесь уже дважды
        // отставала от сервера; паритет стережёт backend/tests/speedup-cost-mirror.test.js.
        const cost = speedupCostFor(leftSec);
        // Номер слота для роута: третий тоже должен ускоряться (2.0.9).
        const slot = q === user?.constructionQueue3 ? 3 : q === user?.constructionQueue2 ? 2 : 1;
        return (
          <div className="iso-town__info-backdrop" onClick={() => setSpeedupFor(null)}>
            <div className="iso-town__info" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <p className="iso-town__info-title">
                {t(speedupFor.nameKey) !== speedupFor.nameKey ? t(speedupFor.nameKey) : speedupFor.name}
              </p>
              <p className="iso-town__info-text">{t('isoTown.speedupLeft', { time: fmtEta(q.finishAt - Date.now()) })}</p>
              <button
                type="button"
                className="iso-town__speedup-btn"
                disabled={speedupBusy || (user?.resources?.crystals || 0) < cost}
                onClick={async () => {
                  /**
                   * 2.0.27. Раньше здесь стоял `catch {}` с пометкой «показывать
                   * нечего». Оказалось — есть что: если сервер отказал или не смог
                   * сохранить (конфликт версии, недоступное хранилище), игрок не
                   * видел НИЧЕГО. Окно оставалось прежним, стройка не двигалась, и
                   * он жал второй раз. Отсюда жалоба «списало алмазы дважды, а
                   * замок не достроился»: молчаливый отказ выглядит ровно как
                   * «нажатие не засчиталось».
                   *
                   * Теперь: ошибка показывается, повторное нажатие заблокировано
                   * на время запроса, а на ЛЮБОМ исходе профиль перечитывается —
                   * экран показывает настоящее состояние сразу, без перезагрузки
                   * страницы (просьба владельца).
                   */
                  if (speedupBusy) return;
                  setSpeedupBusy(true);
                  setSpeedupError('');
                  try {
                    const data = await api('/api/building/speedup', { userId, slot });
                    onUserUpdate?.(data.user);
                    setSpeedupFor(null);
                  } catch (e) {
                    setSpeedupError(e?.message || t('common.error'));
                    // Сервер мог успеть списать и сохранить до сбоя ответа —
                    // показываем то, что на самом деле лежит в профиле.
                    try {
                      const fresh = await api(`/api/user/${userId}`);
                      if (fresh?.user) onUserUpdate?.(fresh.user);
                    } catch { /* перечитать не вышло — оставляем как есть */ }
                  } finally {
                    setSpeedupBusy(false);
                  }
                }}
              >
                {speedupBusy ? '…' : `⚡ ${t('isoTown.speedup')} · ${cost} 💎`}
              </button>
              {speedupError && (
                <p className="iso-town__info-text iso-town__speedup-error">{speedupError}</p>
              )}
              <button type="button" className="iso-town__info-close" onClick={() => { setSpeedupFor(null); setSpeedupError(''); }}>
                {t('common.close')}
              </button>
            </div>
          </div>
        );
      })()}

      {infoFor && (
        <div className="iso-town__info-backdrop" onClick={() => setInfoFor(null)}>
          <div className="iso-town__info" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <p className="iso-town__info-title">
              {t(infoFor.nameKey) !== infoFor.nameKey ? t(infoFor.nameKey) : infoFor.name}
              {buildingLevel(infoFor) != null && (
                <span className="iso-town__info-lvl">{t('common.lvlShort', { n: buildingLevel(infoFor) })}</span>
              )}
            </p>
            <p className="iso-town__info-text">{t(`isoTown.info.${infoFor.id}`)}</p>
            <button type="button" className="iso-town__info-close" onClick={() => setInfoFor(null)}>
              {t('common.close')}
            </button>
          </div>
        </div>
      )}

      {/* Закрытые здания (1.9.72): то же окно «Скоро», что и у прочих
          недоступных разделов — игрок видит один и тот же ответ везде. */}
      {soonTitle && <SoonModal title={soonTitle} onClose={() => setSoonTitle(null)} />}
    </div>
  );
}
