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
  return {
    userId,
    profile: getTelegramProfile(),
    ref: getReferralFromStartParam(),
    initData: getTelegramInitData(),
    guestSecret: getGuestSecret(),
    deviceId: getGuestDeviceId(),
    ...(nick ? { nick } : {}),
    ...(gender === 'male' || gender === 'female' ? { gender } : {}),
  };
}
