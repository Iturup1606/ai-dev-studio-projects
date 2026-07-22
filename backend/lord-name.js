/**
 * Lord display name — shared by profile, leaderboards, PvP.
 */

const PLACEHOLDER_NAMES = new Set(['', 'герой', 'лорд', 'hero', 'lord', 'player', 'игрок']);

function isPlaceholderLordName(name) {
  return PLACEHOLDER_NAMES.has(String(name || '').trim().toLowerCase());
}

/** @returns {{ ok: true, name: string } | { ok: false, error: string, code: string }} */
function normalizeLordName(raw) {
  const name = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!name) {
    return { ok: false, error: 'Введи имя Лорда', code: 'NICK_EMPTY' };
  }
  if (name.length < 2) {
    return { ok: false, error: 'Слишком короткое имя', code: 'NICK_TOO_SHORT' };
  }
  if (name.length > 18) {
    return { ok: false, error: 'Не более 18 символов', code: 'NICK_TOO_LONG' };
  }
  if (/https?:\/\//i.test(name) || /[<>]/.test(name)) {
    return { ok: false, error: 'Недопустимые символы в имени', code: 'NICK_INVALID' };
  }
  return { ok: true, name };
}

function applyLordName(user, raw, { force = false } = {}) {
  const parsed = normalizeLordName(raw);
  if (!parsed.ok) return parsed;
  if (!force && user.firstName && !isPlaceholderLordName(user.firstName) && user.firstName === parsed.name) {
    return { ok: true, name: user.firstName, unchanged: true };
  }
  if (!force && user.firstName && !isPlaceholderLordName(user.firstName) && isPlaceholderLordName(parsed.name)) {
    return { ok: true, name: user.firstName, unchanged: true };
  }
  user.firstName = parsed.name;
  return { ok: true, name: parsed.name };
}

function displayLordName(user) {
  const name = String(user?.firstName || '').trim();
  if (!isPlaceholderLordName(name)) return name;
  const id = String(user?.id || '');
  const tail = id.replace(/^guest_/, '').slice(-4).toUpperCase();
  return tail ? `Лорд ${tail}` : 'Лорд';
}

/**
 * Бесплатное восстановление ника (/api/profile/nick) разрешено только на
 * свежем аккаунте: серверный ник — плейсхолдер или автогенерат «Лорд AB12».
 * Иначе это обход платного /api/profile/rename.
 */
function canRestoreLordName(user) {
  const current = String(user?.firstName || '').trim();
  return isPlaceholderLordName(current) || /^Лорд\s+[A-Z0-9]{2,4}$/i.test(current);
}

module.exports = {
  isPlaceholderLordName,
  canRestoreLordName,
  normalizeLordName,
  applyLordName,
  displayLordName,
};
