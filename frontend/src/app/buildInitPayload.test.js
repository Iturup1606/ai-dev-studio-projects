// WAVE 5 (5-7): Telegram auto-login — initData попадает в payload /api/init
// только внутри Telegram (иначе бэкенд не сможет авторизовать по ней), а вне
// TG ключа в payload нет вовсе: пустая строка бэкенду не нужна.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const platformMock = vi.hoisted(() => ({ initData: '' }));

vi.mock('../platform', () => ({
  getGuestDeviceId: () => 'dev_test',
  getGuestSecret: () => null,
  getReferralFromStartParam: () => null,
  getTelegramInitData: () => platformMock.initData,
  getTelegramProfile: () => (platformMock.initData ? { id: 42, first_name: 'TG' } : {}),
}));

import { buildInitPayload } from './buildInitPayload';

describe('buildInitPayload — initData (5-7)', () => {
  beforeEach(() => {
    platformMock.initData = '';
    localStorage.clear();
  });

  it('внутри Telegram initData попадает в payload', () => {
    platformMock.initData = 'query_id=AAE&user=%7B%22id%22%3A42%7D&hash=abc';
    const payload = buildInitPayload('12345');
    expect(payload.initData).toBe('query_id=AAE&user=%7B%22id%22%3A42%7D&hash=abc');
    expect(payload.userId).toBe('12345');
    expect(payload.profile).toEqual({ id: 42, first_name: 'TG' });
  });

  it('вне Telegram ключа initData в payload нет', () => {
    const payload = buildInitPayload('guest_abc');
    expect('initData' in payload).toBe(false);
    expect(payload.guestSecret).toBeNull();
    expect(payload.deviceId).toBe('dev_test');
  });

  it('ник и валидный пол из localStorage попадают в payload', () => {
    localStorage.setItem('eradon_nick', '  Вася  ');
    localStorage.setItem('eradon_gender', 'female');
    const payload = buildInitPayload('u1');
    expect(payload.nick).toBe('Вася');
    expect(payload.gender).toBe('female');
  });

  it('пустой ник и невалидный пол не попадают', () => {
    localStorage.setItem('eradon_gender', 'unknown-value');
    const payload = buildInitPayload('u1');
    expect('nick' in payload).toBe(false);
    expect('gender' in payload).toBe(false);
  });
});
