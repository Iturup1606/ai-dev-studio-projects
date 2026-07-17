import { describe, it, expect, beforeEach } from 'vitest';
import { getSessionToken, setSessionToken } from './api';

describe('session token storage — remember me', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  it('remember=true persists to localStorage (survives restart)', () => {
    setSessionToken('tok-1', true);
    expect(localStorage.getItem('aob_session')).toBe('tok-1');
    expect(sessionStorage.getItem('aob_session')).toBeNull();
    expect(getSessionToken()).toBe('tok-1');
  });

  it('remember=false keeps the token only in sessionStorage', () => {
    setSessionToken('tok-2', false);
    expect(sessionStorage.getItem('aob_session')).toBe('tok-2');
    expect(localStorage.getItem('aob_session')).toBeNull();
    expect(getSessionToken()).toBe('tok-2');
  });

  it('switching remember on then off does not leave a stale localStorage token', () => {
    setSessionToken('tok-3', true);
    setSessionToken('tok-3', false);
    expect(localStorage.getItem('aob_session')).toBeNull();
    expect(sessionStorage.getItem('aob_session')).toBe('tok-3');
  });

  it('clearing the token removes it from BOTH stores', () => {
    setSessionToken('tok-4', true);
    sessionStorage.setItem('aob_session', 'stray');
    setSessionToken(null);
    expect(localStorage.getItem('aob_session')).toBeNull();
    expect(sessionStorage.getItem('aob_session')).toBeNull();
    expect(getSessionToken()).toBeNull();
  });
});
