import { useEffect, useMemo, useRef } from 'react';
import { resolveLordAvatarTemplateId, heroCardThumbSrc, heroCodexPortraitSrc, HERO_LOCAL } from '../data/heroesCatalog';
import { sceneBackgroundStyle } from '../constants/sceneBackgrounds';
import { preloadImage, extractBackgroundUrls } from '../utils/imagePreload';
import { resolveEquipmentFromUser } from '../app/gameUiShared';
import { serverSquadSlots, sameSlots } from '../utils/squadSlots';
import { saveSquadToStorage } from '../utils/squadStorage';
import { api } from '../utils/api.js';
import { userRevision } from '../utils/userRevision';
import { isMobileClient, userPollIntervalMs } from '../utils/clientDevice';
import EQUIPMENT_CATALOG_LOCAL from '../data/equipment.json';

// Фоновая синхронизация GameApp (preload, отряд, каталоги, polling, таймеры,
// плавающие ресурсы) — перенесено как есть.
export function useGameSync(ctx) {
  const { activeTab, battleResult, battleTeam, equipmentCatalog, expedition, localBonus, mapBattleResult, offlineIncome, onboardingEligible, onboardingStartedRef, prevResourcesRef, setActiveSquadRaw, setActiveTab, setBattleMode, setCastleSubView, setCraftConfig, setEquipmentCatalog, setEquipped, setExpedition, setExpeditionTimeLeft, setInventory, setOnboardingStep, setResourceFloats, setShowOnboarding, setUser, showDaily, starterPulls, t, teamSaveBusyRef, territoryBattleResult, towerResult, user } = ctx;

  useEffect(() => {
    const critical = [];
    const avatarTid = resolveLordAvatarTemplateId(user, user?.heroes || []);
    if (avatarTid) {
      critical.push(heroCardThumbSrc(avatarTid));
      critical.push(heroCodexPortraitSrc(avatarTid));
    }
    const teamHeroes = (user?.heroes || []).filter((h) => battleTeam.includes(h.uid)).slice(0, 3);
    for (const hero of teamHeroes) {
      critical.push(heroCardThumbSrc(hero.templateId));
      critical.push(HERO_LOCAL[hero.templateId]?.battleStance || null);
    }
    const tabStyle = sceneBackgroundStyle(activeTab);
    critical.push(...extractBackgroundUrls(tabStyle));
    critical.push(
      '/images/ui/res/res-gold.webp',
      '/images/ui/res/res-wood.webp',
      '/images/ui/res/res-stone.webp',
      '/images/ui/res/res-crystal.webp',
    );
    const unique = [...new Set(critical.filter(Boolean))];
    unique.slice(0, 16).forEach(preloadImage);
  }, [activeTab, battleTeam, user]);

  useEffect(() => {
    if (!onboardingEligible) {
      setShowOnboarding(false);
      return;
    }
    if (starterPulls || offlineIncome || showDaily) return;
    if (battleResult || towerResult || mapBattleResult || territoryBattleResult) return;

    if (!onboardingStartedRef.current) {
      onboardingStartedRef.current = true;
      const restoredStep = Math.max(0, Math.min(3, user?.tutorialStep || 0));
      setOnboardingStep(restoredStep);
      setActiveTab(restoredStep === 0 ? 'home' : restoredStep === 2 ? 'heroes' : 'battle');
      if (restoredStep === 1 || restoredStep === 3) setBattleMode('monsters');
      setCastleSubView(null);
    }
    setShowOnboarding(true);
  }, [
    onboardingEligible,
    starterPulls,
    offlineIncome,
    showDaily,
    battleResult,
    towerResult,
    mapBattleResult,
    territoryBattleResult,
    user?.tutorialStep,
  ]);

  const heroSquadKey = useMemo(() => {
    if (!user?.heroes?.length) return '';
    const uids = user.heroes.map((h) => h.uid).join(',');
    // Ключ включает ПОЗИЦИИ, а не только состав: перестановка внутри отряда —
    // это смена строя, и синхронизация обязана на неё сработать.
    const slots = Array.isArray(user.activeSquad)
      ? user.activeSquad.map((uid) => uid || '·').join(',')
      : (Array.isArray(user.battleTeam) ? user.battleTeam.join(',') : '');
    return `${user.id}|${uids}|${slots}|${user.battleTeamCleared ? 'cleared' : ''}`;
  }, [user?.id, user?.heroes, user?.battleTeam, user?.activeSquad, user?.battleTeamCleared]);

  /**
   * Синхронизация боевого отряда с профилем.
   *
   * Сервер — единственный источник истины, включая ПУСТОЙ отряд. Раньше здесь
   * стоял фолбэк «нет состава с сервера → берём прошлый локальный, а нет и его →
   * первые три героя». Из-за него снятые герои возвращались сами: игрок убирал
   * отряд, приходил очередной ответ с пустым составом, и старая тройка вставала
   * обратно — до перезагрузки страницы.
   *
   * Позиции тоже приходят с сервера: activeSquad — это три СЛОТА, дырка в
   * середине означает пустое место в строю, а не «сдвинь остальных».
   */
  useEffect(() => {
    if (!user?.heroes?.length) return;
    if (teamSaveBusyRef.current) return;
    // Профиль без отряда вообще — единственный случай «данных нет»: тогда и
    // только тогда оставляем локальный состав как есть.
    const serverSlots = serverSquadSlots(user);
    if (!serverSlots) return;

    setActiveSquadRaw((prev) => {
      if (sameSlots(prev, serverSlots)) return prev;
      saveSquadToStorage(user.id, serverSlots);
      return serverSlots;
    });
  }, [heroSquadKey]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const loadSecondary = () => {
      if (cancelled) return;
      api('/api/equipment/catalog').then((d) => {
        if (!cancelled) setEquipmentCatalog(d.recipes || []);
      }).catch(() => {});
      api('/api/craft/config').then((d) => {
        if (!cancelled) setCraftConfig(d);
      }).catch(() => {});
    };
    const delay = isMobileClient() ? 2500 : 600;
    let idleId;
    let timeoutId;
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(loadSecondary, { timeout: delay + 3000 });
    } else {
      timeoutId = window.setTimeout(loadSecondary, delay);
    }
    return () => {
      cancelled = true;
      if (idleId != null) window.cancelIdleCallback?.(idleId);
      if (timeoutId != null) clearTimeout(timeoutId);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    const catalog = equipmentCatalog.length ? equipmentCatalog : EQUIPMENT_CATALOG_LOCAL;
    const resolved = resolveEquipmentFromUser(user, catalog);
    setEquipped(resolved.equipped);
    setInventory(resolved.inventory);
  }, [user, equipmentCatalog]);

  // Каталог сервера — источник истины, но локальный дополняет поля, которых
  // старая версия сервера ещё не отдаёт (цвет комплекта, диапазоны ролла).
  // Иначе после деплоя фронта карточка предмета молча теряет «что может выпасть».
  const activeEquipmentCatalog = useMemo(() => {
    if (!equipmentCatalog.length) return EQUIPMENT_CATALOG_LOCAL;
    const localById = new Map(EQUIPMENT_CATALOG_LOCAL.map((r) => [r.id, r]));
    return equipmentCatalog.map((r) => {
      const local = localById.get(r.id);
      if (!local) return r;
      return {
        ...r,
        color: r.color || local.color,
        rollRanges: r.rollRanges || local.rollRanges,
      };
    });
  }, [equipmentCatalog]);

  useEffect(() => {
    if (!user?.id) return;
    const pollId = user.id;
    const intervalMs = userPollIntervalMs();
    let timer = null;

    const poll = () => {
      api(`/api/user/${pollId}`)
        // Дедуп: пустой полл (изменился только таймерный шум — updatedAt,
        // msRemaining, дробная пассивка) НЕ должен ререндерить всё дерево.
        // Возвращаем prev — ссылка та же, React пропускает ререндер.
        .then((d) => setUser((prev) => (
          prev && userRevision(prev) === userRevision(d.user) ? prev : d.user
        )))
        .catch(() => {});
    };

    const startPoll = () => {
      if (timer) clearInterval(timer);
      if (document.visibilityState === 'hidden') return;
      timer = setInterval(poll, intervalMs);
    };

    startPoll();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        poll();
        startPoll();
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user?.id]);

  // ---------- Таймер похода (Маяк героев) ----------
  useEffect(() => {
    if (!expedition.active || expedition.ready) return;
    const t = setInterval(() => {
      const msLeft = expedition.readyAt - Date.now();
      if (msLeft <= 0) {
        setExpedition(prev => ({ ...prev, ready: true }));
        setExpeditionTimeLeft('00:00:00');
        clearInterval(t);
        return;
      }
      const h = Math.floor(msLeft / 3_600_000);
      const m = Math.floor((msLeft % 3_600_000) / 60_000);
      const s = Math.floor((msLeft % 60_000) / 1000);
      setExpeditionTimeLeft(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
    }, 1000);
    return () => clearInterval(t);
  }, [expedition.active, expedition.ready, expedition.readyAt]);


  // ---------- Опыт Лорда начисляется на сервере после боёв ----------

  useEffect(() => {
    try {
      localStorage.setItem('eradon_local_bonus', JSON.stringify(localBonus));
    } catch { /* ignore */ }
  }, [localBonus]);

  const displayResources = useMemo(() => {
    if (!user) return null;
    const res = user.resources || {};
    return {
      ...res,
      // Spendable resources must always come from the server profile.
      gold: res.gold || 0,
      crystals: res.crystals || 0,
      goldCap: user.goldCap || 0,
    };
  }, [user, localBonus.gold, localBonus.crystals]);

  useEffect(() => {
    if (!displayResources) return;
    if (!prevResourcesRef.current) {
      prevResourcesRef.current = displayResources;
      return;
    }
    const keys = ['gold', 'wood', 'stone', 'crystals'];
    const spawned = [];
    keys.forEach((key) => {
      const delta = (displayResources[key] || 0) - (prevResourcesRef.current[key] || 0);
      if (delta > 0.5) {
        spawned.push({
          id: `${key}-${Date.now()}-${Math.random()}`,
          key,
          amount: delta,
          x: 10 + Math.random() * 80,
          y: 14 + Math.random() * 10,
        });
      }
    });
    if (spawned.length) {
      setResourceFloats((prev) => [...prev, ...spawned]);
      spawned.forEach((entry) => {
        // Таймер в общем реестре: при размонтировании гасим все разом, иначе
        // setState прилетал в уже снятый компонент.
        const id = setTimeout(() => {
          floatTimersRef.current.delete(id);
          setResourceFloats((prev) => prev.filter((x) => x.id !== entry.id));
        }, 1500);
        floatTimersRef.current.add(id);
      });
    }
    prevResourcesRef.current = displayResources;
  }, [displayResources]);

  // Таймеры всплывающих ресурсов НЕ гасим при перезапуске эффекта выше (они
  // ещё не доиграли анимацию) — только при размонтировании всего хука.
  const floatTimersRef = useRef(new Set());
  useEffect(() => () => {
    floatTimersRef.current.forEach((id) => clearTimeout(id));
    floatTimersRef.current.clear();
  }, []);

  return { displayResources, activeEquipmentCatalog };
}
