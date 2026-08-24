import { useCallback, useEffect } from 'react';
import { api, setSessionToken, setApiInitHandler, isViewerMode } from '../utils/api.js';
import { buildInitPayload } from '../app/buildInitPayload';
import { setGuestSecret, setCanonicalUserId } from '../platform';
import { isPlaceholderLordName } from '../utils/lordName';
import { canShowDailyLogin } from '../app/appConstants';
import { setElitePassPerks } from '../utils/elitePassPerks';

// Initial /api/init is retried a few times before the player sees a failure: a
// serverless cold start can take seconds and mobile links drop single requests.
export const LOAD_RETRY_MAX = 3;
const LOAD_RETRY_DELAYS = [1200, 2500];

/** Short, non-identifying code the player can quote to support. */
function makeErrorId() {
  return `E-${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

// Загрузка/ретраи начальной сессии GameApp — перенесено как есть.
export function useGameLoader(ctx) {
  const { clientUserId, craftConfig, initInFlightRef, loadOkRef, lord, reportError, setCraftConfig, setEquipmentCatalog, setError, setErrorId, setExpedition, setLordNick, setOfflineIncome, setRetryState, setShowDaily, setStarterPulls, setUser, userId, userRef } = ctx;

  const loadGameConfig = useCallback(async () => {
    try {
      // Версию для notModified берём только если реально есть закэшированный конфиг,
      // иначе на свежей сессии сервер вернёт notModified и мы останемся без craftConfig.
      let cachedVer = '';
      try {
        const haveCache = !!sessionStorage.getItem('aob_craft_config');
        cachedVer = haveCache ? (sessionStorage.getItem('aob_config_version') || '') : '';
      } catch { /* ignore */ }
      const q = cachedVer ? `?v=${encodeURIComponent(cachedVer)}` : '';
      const data = await api(`/api/game-config${q}`);
      if (data.notModified) return;
      if (data.craftConfig) {
        setCraftConfig(data.craftConfig);
        try { sessionStorage.setItem('aob_craft_config', JSON.stringify(data.craftConfig)); } catch { /* ignore */ }
      }
      if (data.equipmentCatalog?.length) setEquipmentCatalog(data.equipmentCatalog);
      // Плюшки элитного пропуска — числами с сервера, для описания в магазине.
      if (data.elitePassPerks) setElitePassPerks(data.elitePassPerks);
      if (data.version) {
        try { sessionStorage.setItem('aob_config_version', data.version); } catch { /* ignore */ }
      }
    } catch { /* ignore — local fallbacks remain */ }
  }, []);

  const loadUser = useCallback(async () => {
    // Дедуп: параллельные вызовы (эффект + авто-ретрай гостевого ключа) конфликтуют
    // на /api/init и второй возвращает 403 (гонка device/secret). Возвращаем один промис.
    if (initInFlightRef.current) return initInFlightRef.current;
    const run = (async () => {
    try {
      const data = await api('/api/init', buildInitPayload(clientUserId));
      if (data.sessionToken) setSessionToken(data.sessionToken);
      if (data.guestSecret) setGuestSecret(data.guestSecret);
      if (data.user?.id) setCanonicalUserId(data.user.id);
      setUser(data.user);
      setError('');
      loadOkRef.current = true;
      // A purchase needs an on-chain lookup. /api/init deliberately does no RPC,
      // so kick the heavy recovery off in the BACKGROUND — the game stays fully
      // usable and the reward + notification appear on their own when found.
      if (data.shopRecoveryPending && data.user?.id) {
        const recoverUserId = data.user.id;
        setTimeout(() => {
          api('/api/real-shop/reconcile', { userId: recoverUserId })
            .then((r) => { if (r?.count > 0 && r.user) setUser(r.user); })
            .catch(() => { /* background best-effort; never blocks the player */ });
        }, 1500);
      }
      const serverNick = String(data.user?.firstName || '').trim();
      // 1.9.39: локальный ник действителен ТОЛЬКО для того аккаунта, которому
      // принадлежит. Раньше привязки не было: зайдя на телефоне под другим
      // логином, игрок видел имя прошлого аккаунта — и оно записывалось новому
      // профилю через /api/profile/nick. Ключ владельца пишется рядом с ником;
      // при несовпадении локальный ник просто игнорируется.
      const localNick = (() => {
        try {
          const owner = String(localStorage.getItem('eradon_nick_uid') || '').trim();
          if (owner && data.user?.id && owner !== String(data.user.id)) return '';
          return String(localStorage.getItem('eradon_nick') || '').trim();
        } catch { return ''; }
      })();
      const placeholder = isPlaceholderLordName(serverNick);
      // В режиме просмотра чужого профиля (админ) ник ПОКАЗЫВАЕМ, но НЕ пишем в
      // localStorage: иначе собственный ник админа затирался ником того, кого
      // он открыл, и оставался таким после выхода из просмотра.
      const viewing = isViewerMode();
      if (serverNick && !placeholder) {
        setLordNick(serverNick);
        if (!viewing) {
          try {
            localStorage.setItem('eradon_nick', serverNick);
            if (data.user?.id) localStorage.setItem('eradon_nick_uid', String(data.user.id));
          } catch { /* ignore */ }
        }
      } else if (localNick && data.user?.id && !viewing) {
        try {
          const nickRes = await api('/api/profile/nick', { userId: data.user.id, nick: localNick });
          if (nickRes?.user) setUser(nickRes.user);
          if (nickRes?.firstName) {
            setLordNick(nickRes.firstName);
            try { localStorage.setItem('eradon_nick_uid', String(data.user.id)); } catch { /* ignore */ }
          }
        } catch { /* init already tried; ignore */ }
      }
      if (data.user?.expedition) {
        const exp = data.user.expedition;
        setExpedition({
          active: !!exp.active,
          readyAt: exp.readyAt || null,
          ready: !!exp.ready,
        });
      }
      if (data.starterPulls) setStarterPulls(data.starterPulls);
      if (data.offline) setOfflineIncome(data.offline);
      if (data.user && canShowDailyLogin(data.user) && !data.starterPulls) {
        setShowDaily(true);
      }
      const scheduleConfig = () => loadGameConfig(data.configVersion);
      if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(scheduleConfig, { timeout: 3000 });
      } else {
        setTimeout(scheduleConfig, 200);
      }
    } catch (e) {
      // Гостевые гонки на init (device/secret) авто-восстанавливаются следующим
      // запросом — не показываем баннер, если профиль уже загружен.
      const guestRace = e?.code === 'GUEST_SECRET_REQUIRED'
        || e?.code === 'GUEST_SECRET_INVALID'
        || e?.code === 'GUEST_DEVICE_MISMATCH'
        || e?.code === 'GUEST_DEVICE_REQUIRED';
      if (!(guestRace && userRef.current)) reportError(e);
      loadOkRef.current = false;
    }
    })();
    initInFlightRef.current = run;
    try { await run; } finally { initInFlightRef.current = null; }
  }, [clientUserId, reportError, loadGameConfig]);

  const withUserRetry = useCallback(async (fn) => {
    try {
      return await fn();
    } catch (e) {
      if (e.code === 'USER_NOT_INITIALIZED' || e.meta?.code === 'USER_NOT_INITIALIZED') {
        await loadUser();
        return await fn();
      }
      throw e;
    }
  }, [loadUser]);

  useEffect(() => {
    setApiInitHandler(loadUser);
    return () => setApiInitHandler(null);
  }, [loadUser]);

  // A cold serverless start takes a few seconds and a mobile connection can drop
  // a single request. Retry the initial load on its own before telling the player
  // it failed. This NEVER creates a new profile — it re-runs /api/init for the
  // same canonical userId (loadUser reports failure via loadOkRef, it doesn't throw).
  const runLoadWithRetries = useCallback(async () => {
    for (let attempt = 1; attempt <= LOAD_RETRY_MAX; attempt += 1) {
      setRetryState({ busy: attempt > 1, attempt });
      loadOkRef.current = false;
      initInFlightRef.current = null; // let each attempt issue a fresh request
      await loadUser();
      if (loadOkRef.current) {
        setRetryState({ busy: false, attempt: 0 });
        setErrorId('');
        return true;
      }
      if (attempt < LOAD_RETRY_MAX) {
        await new Promise((r) => { setTimeout(r, LOAD_RETRY_DELAYS[attempt - 1] || 2000); });
      }
    }
    setRetryState({ busy: false, attempt: 0 });
    setErrorId(makeErrorId());
    return false;
  }, [loadUser]);

  const retryLoad = useCallback(() => {
    setError('');
    setErrorId('');
    runLoadWithRetries();
  }, [runLoadWithRetries]);

  useEffect(() => { runLoadWithRetries(); }, [runLoadWithRetries]);
  return { withUserRetry, retryLoad };
}
