import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Режим правки раскладки альянса (1.9.26, просьба владельца: «включи меню
 * правки, я чуть переставлю»).
 *
 * Как работает: кнопка «✎» включает режим, после чего любой блок сцены можно
 * таскать пальцем, а угол — тянуть за правый нижний край. Координаты считаются
 * в ПРОЦЕНТАХ сцены — ровно в том виде, в каком лежат в allianceLayout.js,
 * поэтому готовые значения можно просто перенести в код.
 *
 * Правки живут в localStorage до перезагрузки-сброса: владелец двигает блоки,
 * жмёт «Скопировать» и присылает результат — никакой серверной части здесь нет
 * и быть не должно, это инструмент разработки, а не игровая механика.
 *
 * 1.9.34: правится КАЖДЫЙ элемент отдельно, а не блок целиком:
 *   • блок сцены (position: absolute) — двигается и меняет ширину/высоту в % ;
 *   • картинка в потоке (data-edit-inline) — сдвиг transform, размер в пикселях;
 *   • надпись (data-edit-text) — сдвиг transform, а угол меняет КЕГЛЬ шрифта.
 *
 * 1.9.35: правится ЛЮБОЙ элемент, даже если ему не проставили ключ в коде
 * (замечание владельца: «когда нажимаю правку перется всё — и аватар, и имя, и
 * вклад, а надо по отдельности»). Для таких элементов ключ выводится из их
 * собственных классов, а правка применяется отдельным правилом CSS: аватары
 * всех строк списка — это один и тот же класс, поэтому и двигаются вместе, но
 * независимо от имени и вклада рядом.
 */

const STORAGE_KEY = 'aob_alliance_layout_edit';

/**
 * Версия черновика правок (2.0.8).
 *
 * Черновик из localStorage ПЕРЕКРЫВАЕТ раскладку из кода — в этом весь смысл
 * инструмента, пока рисуют. Но как только значения перенесены в
 * allianceLayoutV3.js, старый черновик становится вредным: он продолжает
 * перекрывать код у того, кто когда-то правил, и новые правки раскладки до
 * него просто не доезжают. Кнопки «сбросить» на экране больше нет, руками
 * localStorage игрок не чистит.
 *
 * Поэтому: перенёс правки в код — подними число. Черновики прошлых версий
 * отбрасываются при первом же открытии альянса.
 */
const DRAFT_VERSION = 3;

/** Служебные классы сцены: по ним нельзя опознать конкретный элемент. */
const GENERIC = new Set(['al-stage__box', 'al-stage__hit', 'al-stage__cta', 'al-stage__scroll']);

/**
 * Контекст правки для панелей разделов: они не знают про редактор, но берут
 * отсюда обёртку `at(key, rect)` — стиль блока с учётом ручного смещения.
 */
export const StageEditContext = createContext({ at: (_key, rect) => rect, tab: '' });

/** Хелпер панели: стиль блока с учётом правок + имя текущей вкладки. */
export function useStageBox() {
  return useContext(StageEditContext);
}

function readSaved() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    // Черновик прошлой версии (значения уже в коде) — выбрасываем, иначе он
    // навсегда перекрыл бы раскладку у того, кто когда-то её правил.
    if (!raw || raw.__v !== DRAFT_VERSION) {
      localStorage.removeItem(STORAGE_KEY);
      return {};
    }
    const { __v, ...overrides } = raw;
    return overrides;
  } catch {
    return {};
  }
}

/** Свои классы элемента (без служебных и без состояний is-*). */
function ownClasses(el) {
  return Array.from(el.classList || []).filter((c) => !GENERIC.has(c) && !c.startsWith('is-'));
}

/**
 * Устойчивый селектор элемента без ключа: поднимаемся до ближайшего предка со
 * своим классом и дописываем путь по номеру ребёнка. Классы у нас статические,
 * поэтому селектор переживает перерисовку.
 */
function autoSelector(el, stage) {
  const parts = [];
  let node = el;
  while (node && node !== stage && parts.length < 5) {
    const cls = ownClasses(node);
    if (cls.length) {
      parts.unshift(`.${cls.join('.')}`);
      return parts.join(' > ');
    }
    const parent = node.parentElement;
    if (!parent) break;
    parts.unshift(`${node.tagName.toLowerCase()}:nth-child(${Array.prototype.indexOf.call(parent.children, node) + 1})`);
    node = parent;
  }
  return parts.length ? parts.join(' > ') : null;
}

/** Правила CSS для элементов без ключа. */
function autoCss(overrides) {
  const out = [];
  for (const [key, ov] of Object.entries(overrides)) {
    if (!key.startsWith('auto|') || !ov) continue;
    const [, screen, selector] = key.split('|');
    if (!selector) continue;
    const decl = [];
    const tx = ov.tx || 0;
    const ty = ov.ty || 0;
    const scale = ov.scale || 1;
    if (tx || ty || scale !== 1) {
      decl.push(`transform:translate(${tx}px,${ty}px) scale(${scale}) !important`);
    }
    if (ov.fontSize) decl.push(`font-size:${ov.fontSize}px !important`);
    // Строчному элементу (span, b, em) transform не применяется вовсе —
    // поэтому такие делаем inline-block, иначе перетаскивание «не работает».
    if (ov.inline) decl.push('display:inline-block !important');
    if (!decl.length) continue;
    out.push(`.al-stage[data-screen="${screen}"] ${selector}{${decl.join(';')}}`);
  }
  return out.join('\n');
}

export default function useStageEditor(screen = '') {
  const [editing, setEditing] = useState(false);
  const [overrides, setOverrides] = useState(readSaved);
  const stageRef = useRef(null);
  const dragRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...overrides, __v: DRAFT_VERSION }));
    } catch { /* приватный режим — просто не сохраняем */ }
  }, [overrides]);

  /** Стиль блока с учётом ручной правки. */
  const styleFor = useCallback((key, base) => {
    const ov = overrides[key];
    if (!ov) return base;
    return { ...base, ...ov };
  }, [overrides]);

  const onPointerDown = useCallback((e) => {
    if (!editing) return;
    const stage = stageRef.current;
    if (!stage || e.target.closest('.al-stage__editor')) return;
    // Ищем САМЫЙ ВНУТРЕННИЙ элемент, который можно опознать: сначала свой
    // ключ, иначе собственный класс. Так подпись, иконка и число в одной
    // строке правятся по отдельности, а не тянутся всей строкой.
    let el = e.target;
    while (el && el !== stage && !el.dataset?.editKey && !ownClasses(el).length) el = el.parentElement;
    if (!el || el === stage) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stage.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    // Тянем за правый нижний угол (14×14 px) — меняем размер, иначе двигаем.
    const resizing = (elRect.right - e.clientX) < 14 && (elRect.bottom - e.clientY) < 14;
    const style = getComputedStyle(el);
    const auto = !el.dataset?.editKey;
    const key = auto ? `auto|${screen}|${autoSelector(el, stage)}` : el.dataset.editKey;
    if (auto && key.endsWith('|null')) return;
    const prev = overrides[key] || {};

    if (auto) {
      dragRef.current = {
        key,
        auto,
        resizing,
        startX: e.clientX,
        startY: e.clientY,
        // Кегль правим только у элементов с одним лишь текстом внутри: у
        // остальных угол масштабирует саму картинку.
        text: el.children.length === 0 && Boolean(el.textContent?.trim()),
        inlineTag: style.display === 'inline',
        fontPx: prev.fontSize || parseFloat(style.fontSize) || 12,
        baseTx: prev.tx || 0,
        baseTy: prev.ty || 0,
        baseScale: prev.scale || 1,
      };
      el.setPointerCapture?.(e.pointerId);
      return;
    }

    // Текстовый элемент правим кеглем: у него нет своей коробки, и менять
    // ширину/высоту бессмысленно.
    const text = el.dataset.editText != null;
    const inline = !text && (el.dataset.editInline != null || style.position !== 'absolute');
    const tx = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(prev.transform || '');
    dragRef.current = {
      key,
      text,
      fontPx: parseFloat(style.fontSize) || 12,
      inline,
      resizing,
      startX: e.clientX,
      startY: e.clientY,
      stageW: rect.width,
      stageH: rect.height,
      pxW: elRect.width,
      pxH: elRect.height,
      baseTx: tx ? Number(tx[1]) : 0,
      baseTy: tx ? Number(tx[2]) : 0,
      left: ((elRect.left - rect.left) / rect.width) * 100,
      top: ((elRect.top - rect.top) / rect.height) * 100,
      width: (elRect.width / rect.width) * 100,
      height: (elRect.height / rect.height) * 100,
    };
    el.setPointerCapture?.(e.pointerId);
  }, [editing, overrides, screen]);

  const onPointerMove = useCallback((e) => {
    const d = dragRef.current;
    if (!d) return;
    const round = (n) => Math.round(n * 10) / 10;
    const px = e.clientX - d.startX;
    const py = e.clientY - d.startY;

    // Элемент без ключа: правка уезжает в отдельное правило CSS, поэтому
    // храним не строку стиля, а числа — их же удобнее переносить в код.
    if (d.auto) {
      setOverrides((prev) => ({
        ...prev,
        [d.key]: {
          ...prev[d.key],
          inline: d.inlineTag || undefined,
          ...(d.resizing
            ? (d.text
              ? { fontSize: Math.max(6, round(d.fontPx + px / 4)) }
              : { scale: Math.max(0.2, round((d.baseScale + px / 120) * 100) / 100) })
            : { tx: round(d.baseTx + px), ty: round(d.baseTy + py) }),
        },
      }));
      return;
    }

    // Текст (1.9.34): тянем за угол — меняем КЕГЛЬ, а не коробку. Просьба
    // владельца: «двигать и увеличивать тексты и рисунки каждый отдельно».
    if (d.text) {
      setOverrides((prev) => ({
        ...prev,
        [d.key]: {
          ...prev[d.key],
          ...(d.resizing
            ? { fontSize: `${Math.max(6, Math.round((d.fontPx + px / 4) * 10) / 10)}px` }
            : { transform: `translate(${round(d.baseTx + px)}px, ${round(d.baseTy + py)}px)` }),
        },
      }));
      return;
    }
    if (d.inline) {
      setOverrides((prev) => ({
        ...prev,
        [d.key]: {
          ...prev[d.key],
          ...(d.resizing
            // Тянем по диагонали — иконка масштабируется пропорционально.
            ? { width: `${round(Math.max(6, d.pxW + px))}px`, height: `${round(Math.max(6, d.pxH + px))}px` }
            : { transform: `translate(${round(d.baseTx + px)}px, ${round(d.baseTy + py)}px)` }),
        },
      }));
      return;
    }
    const dx = (px / d.stageW) * 100;
    const dy = (py / d.stageH) * 100;
    setOverrides((prev) => ({
      ...prev,
      // Мержим с прежним: перетаскивание не должно стирать выставленный размер.
      [d.key]: {
        ...prev[d.key],
        ...(d.resizing
          ? { width: `${round(Math.max(2, d.width + dx))}%`, height: `${round(Math.max(1, d.height + dy))}%` }
          : { left: `${round(d.left + dx)}%`, top: `${round(d.top + dy)}%` }),
      },
    }));
  }, []);

  const onPointerUp = useCallback(() => { dragRef.current = null; }, []);

  // В режиме правки клики по кнопкам сцены не должны срабатывать: иначе
  // попытка подвинуть вкладку переключала бы раздел.
  const onClickCapture = useCallback((e) => {
    if (!editing || e.target.closest('.al-stage__editor')) return;
    e.preventDefault();
    e.stopPropagation();
  }, [editing]);

  const copy = useCallback(async () => {
    const text = JSON.stringify(overrides, null, 2);
    try {
      await navigator.clipboard?.writeText(text);
      return true;
    } catch {
      return false;
    }
  }, [overrides]);

  const reset = useCallback(() => setOverrides({}), []);

  return {
    editing,
    setEditing,
    overrides,
    styleFor,
    stageRef,
    // Правила для элементов без ключа — сцена вешает их своим <style>.
    css: useMemo(() => autoCss(overrides), [overrides]),
    handlers: editing
      ? { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClickCapture }
      : {},
    copy,
    reset,
    count: Object.keys(overrides).length,
  };
}
