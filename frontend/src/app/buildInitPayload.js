import {
  getGuestDeviceId,
  getGuestSecret,
  getReferralFromStartParam,
  getTelegramInitData,
  getTelegramProfile,
} from '../platform';

export function buildInitPayload(userId) {
  let nick = '';
  let gender = '';
  try {
    nick = String(localStorage.getItem('eradon_nick') || '').trim();
    gender = String(localStorage.getItem('eradon_gender') || '').trim();
  } catch { /* ignore */ }
  // initData — только внутри Telegram: вне TG это пустая строка, и бэкенд её
  // игнорирует, поэтому пустой ключ в payload не кладём вовсе.
  const initData = getTelegramInitData();
  return {
    userId,
    profile: getTelegramProfile(),
    ref: getReferralFromStartParam(),
    ...(initData ? { initData } : {}),
    guestSecret: getGuestSecret(),
    deviceId: getGuestDeviceId(),
    ...(nick ? { nick } : {}),
    ...(gender === 'male' || gender === 'female' ? { gender } : {}),
  };
}
