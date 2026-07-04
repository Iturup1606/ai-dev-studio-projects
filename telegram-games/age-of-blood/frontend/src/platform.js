const GUEST_ID_KEY = 'eradon_guest_id';

function getOrCreateGuestId() {
  try {
    const saved = localStorage.getItem(GUEST_ID_KEY);
    if (saved) return saved;
    const id = `guest_${Math.random().toString(36).slice(2, 11)}`;
    localStorage.setItem(GUEST_ID_KEY, id);
    return id;
  } catch {
    return `guest_${Math.random().toString(36).slice(2, 11)}`;
  }
}

/** ID игрока (пока без Telegram Mini App — стабильный гостевой). */
export function getUserId() {
  return getOrCreateGuestId();
}

/** Профиль из Telegram — пустой, пока Mini App не подключён. */
export function getTelegramProfile() {
  return {};
}

/** Реферальный start_param — пока не используется. */
export function getReferralFromStartParam() {
  return null;
}

/** Приглашение друга — копирует ссылку в буфер. */
export function shareInviteLink(link) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(link).then(() => {
      window.alert('Ссылка скопирована:\n' + link);
    }).catch(() => {
      window.prompt('Скопируйте ссылку:', link);
    });
    return;
  }
  window.prompt('Скопируйте ссылку:', link);
}
