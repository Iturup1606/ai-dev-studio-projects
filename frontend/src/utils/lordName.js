// Плейсхолдерные ники — зеркало backend/lord-name.js (PLACEHOLDER_NAMES +
// автогенерат «Лорд AB12» из canRestoreLordName). Держать синхронным:
// если на бэке набор пополнится, пополнить и здесь.
const PLACEHOLDER_RE = /^(герой|лорд|hero|lord|player|игрок)$/i;
const AUTOGEN_RE = /^Лорд\s+[A-Z0-9]{2,4}$/i;

/** true, если серверный ник — плейсхолдер/автогенерат, т.е. игрок имя ещё не задавал. */
export function isPlaceholderLordName(name) {
  const n = String(name || '').trim();
  return !n || PLACEHOLDER_RE.test(n) || AUTOGEN_RE.test(n);
}
