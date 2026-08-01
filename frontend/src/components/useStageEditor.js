import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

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
 * Ключ уникален у каждого элемента, поэтому соседние подписи не едут вместе.
 */

const STORAGE_KEY = 'aob_alliance_layout_edit';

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
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

export default function useStageEditor(enabledByDefault = false) {
  const [editing, setEditing] = useState(enabledByDefault);
  const [overrides, setOverrides] = useState(readSaved);
  const stageRef = useRef(null);
  const dragRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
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
    const el = e.target.closest('[data-edit-key]');
    const stage = stageRef.current;
    if (!el || !stage) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stage.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    // Тянем за правый нижний угол (12×12 px) — меняем размер, иначе двигаем.
    const resizing = (elRect.right - e.clientX) < 14 && (elRect.bottom - e.clientY) < 14;
    const key = el.dataset.editKey;
    // Иконки наград (1.9.30) — не блоки сцены: они стоят в потоке строки и
    // повторяются в каждой из тридцати строк. Абсолютные проценты им не
    // подходят, поэтому у них своя правка: сдвиг через transform и размер в
    // пикселях. Один ключ на тип награды — двигается сразу весь тип.
    // Инлайновый элемент (иконка в потоке) двигается transform-ом, а не
    // процентами: left/top на нём просто ничего не делают. Раньше это
    // определялось только атрибутом, и иконки альянса попадали в «блочную»
    // ветку — перетаскивание стирало заданный размер.
    const style = getComputedStyle(el);
    // Текстовый элемент правим кеглем: у него нет своей коробки, и менять
    // ширину/высоту бессмысленно.
    const text = el.dataset.editText != null;
    const inline = !text && (el.dataset.editInline != null || style.position !== 'absolute');
    const prev = overrides[key] || {};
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
  }, [editing, overrides]);

  const onPointerMove = useCallback((e) => {
    const d = dragRef.current;
    if (!d) return;
    const round = (n) => Math.round(n * 10) / 10;
    // Текст (1.9.34): тянем за угол — меняем КЕГЛЬ, а не коробку. Просьба
    // владельца: «двигать и увеличивать тексты и рисунки каждый отдельно».
    if (d.text) {
      const px = e.clientX - d.startX;
      const py = e.clientY - d.startY;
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
      const px = e.clientX - d.startX;
      const py = e.clientY - d.startY;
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
    const dx = ((e.clientX - d.startX) / d.stageW) * 100;
    const dy = ((e.clientY - d.startY) / d.stageH) * 100;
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
    handlers: editing ? { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } : {},
    copy,
    reset,
    count: Object.keys(overrides).length,
  };
}
