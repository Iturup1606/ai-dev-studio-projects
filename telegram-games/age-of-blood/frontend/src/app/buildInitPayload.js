import {
  getGuestDeviceId,
  getGuestSecret,
  getReferralFromStartParam,
  getTelegramInitData,
  getTelegramProfile,
} from '../platform';

export function buildInitPayload(userId) {
  let nick = '';
  try {
    nick = String(localStorage.getItem('eradon_nick') || '').trim();
  } catch { /* ignore */ }
  return {
    userId,
    profile: getTelegramProfile(),
    ref: getReferralFromStartParam(),
    initData: getTelegramInitData(),
    guestSecret: getGuestSecret(),
    deviceId: getGuestDeviceId(),
    ...(nick ? { nick } : {}),
  };
}
