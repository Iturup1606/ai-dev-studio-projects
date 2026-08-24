import { api } from '../utils/api.js';
import { trackGameEvent } from '../utils/gameAnalytics';
import { normalizeAppError } from '../app/gameUiShared';

// Обработчики действий GameApp — перенесены как есть (plain functions,
// пересоздаются на каждый рендер, как и в App.jsx).
export function useGameActions(ctx) {
  const { advanceTutorialServer, battleTeam, claimingQuestId, confirm, dailyClaimBusy, fightBusy, finishOnboarding, navigate, onboardingStep, reportError, returningClaimingId, setBattleBossChestDrop, setBattleChestDrop, setBattleCombatReport, setBattleIsNewFloor, setBattleMeta, setBattleMode, setBattleResult, setBattleReward, setBattleTeamSnapshot, setClaimingQuestId, setCraftReveal, setDailyClaimBusy, setError, setExpedition, setFightBusy, setLastPulls, setMapBattleMeta, setMapBattleResult, setMapContext, setOnboardingStep, setOpponentName, setPvpOutcome, setReturningClaimingId, setShardResult, setShowDaily, setTerritoryAttackBusy, setTerritoryBattleMeta, setTerritoryBattleResult, setTowerFightError, setTowerResult, setUser, t, territoryAttackBusy, user, userId, withUserRetry } = ctx;

  function startExpedition() {
    api('/api/expedition/start', { userId })
      .then((data) => {
        setUser(data.user);
        setExpedition({
          active: !!data.expedition?.active,
          readyAt: data.expedition?.readyAt || null,
          ready: !!data.expedition?.ready,
        });
      })
      .catch(reportError);
  }

  function claimExpedition() {
    api('/api/expedition/claim', { userId })
      .then((data) => {
        setUser(data.user);
        setExpedition({ active: false, readyAt: null, ready: false });
      })
      .catch(reportError);
  }

  async function claimQuest(questId) {
    if (claimingQuestId) return;
    setClaimingQuestId(questId);
    try {
      const data = await api('/api/quests/claim', { userId, questId });
      trackGameEvent(userId, 'daily_quest_claim', { questId });
      setUser(data.user);
      setError('');
    } catch (e) {
      const msg = normalizeAppError(e, t);
      const already = /награда уже получена|already.?claimed/i.test(msg);
      if (already) {
        // Синхронизируем с сервером — не помечаем claimed локально вслепую
        // (иначе кнопка «Забрать» снова появится после poll).
        try {
          const fresh = await api(`/api/user/${userId}`);
          if (fresh?.user) {
            setUser(fresh.user);
            const q = (fresh.user.dailyQuests || []).find((item) => item.id === questId);
            if (q?.claimed) {
              setError('');
              return;
            }
            if (q?.claimable) {
              setError(t('errors.claimRetry'));
              return;
            }
          }
        } catch {
          /* fall through */
        }
        setError(msg);
        return;
      }
      if (/слишком много запросов|too many/i.test(msg)) {
        setError(t('errors.tooManyRequests'));
        return;
      }
      setError(msg);
    } finally {
      setClaimingQuestId(null);
    }
  }

  async function claimReturningQuest(questId) {
    if (returningClaimingId) return;
    setReturningClaimingId(questId);
    try {
      const data = await api('/api/returning/claim', { userId, questId });
      trackGameEvent(userId, 'returning_quest_claim', { questId });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setReturningClaimingId(null);
    }
  }

  // ---------- API-действия ----------
  async function handleSummon(count) {
    setError('');
    try {
      const data = await api('/api/summon', { userId, count });
      setUser(data.user);
      setLastPulls(data.pulls);
    } catch (e) {
      setError(normalizeAppError(e, t));
    }
  }

  async function handleGoldSummon(count) {
    setError('');
    try {
      const data = await api('/api/summon/gold', { userId, count });
      setUser(data.user);
      setLastPulls(data.pulls);
    } catch (e) {
      setError(normalizeAppError(e, t));
    }
  }

  // Карта призыва за золото (1.4.8): 200k🪙, кулдаун 2 дня на backend.
  async function handleBuyGoldCard() {
    setError('');
    try {
      const data = await api('/api/summon/buy-card-gold', { userId });
      setUser(data.user);
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e; // AltarPanel покажет текст ошибки в summonError
    }
  }

  async function handleLevelUp(heroUid) {
    try {
      const data = await api('/api/hero/levelup', { userId, heroUid });
      setUser(data.user);
      if (onboardingStep === 2) {
        trackGameEvent(userId, 'onboarding_action', { action: 'hero_levelup' });
        setOnboardingStep(3);
        advanceTutorialServer();
        navigate('battle');
        setBattleMode('monsters');
      }
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handleSkillUp(heroUid, slot) {
    try {
      const data = await api('/api/hero/skill/upgrade', { userId, heroUid, slot });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  // 1.9.14: экспертиза слита с прокачкой характеристик — отдельного роута
  // allocate/reset больше нет, всё качается через handleStatUpgrade.

  // Прокачка характеристик героя (statLevels) — ошибка пробрасывается,
  // ExpertiseSection покажет нехватку ресурсов из e.meta.missing.
  async function handleStatUpgrade(heroUid, stat) {
    const data = await api('/api/hero/stats/upgrade', { userId, heroUid, stat });
    setUser(data.user);
  }

  /**
   * Сброс прокачки героя: 'level' | 'skills' | 'stats'.
   *
   * Нужен рынку: продать можно только чистого героя. Возврат — 75%, и считает
   * его СЕРВЕР; экран печатает hero.reset, а не пересчитывает цены сам.
   *
   * Ошибку пробрасываем: кнопка сброса показывает её на месте, а не молча
   * оставляет игрока гадать, почему ничего не изменилось.
   */
  async function handleHeroReset(heroUid, what) {
    const data = await api(`/api/hero/reset/${what}`, { userId, heroUid });
    setUser(data.user);
    return data;
  }

  async function handleStarUp(heroUid) {
    try {
      const data = await api('/api/hero/star-up', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  // 1.4.9: докупка боёв — +10 попыток за 200 алмазов в выбранном режиме.
  // PvP — дневной пул: купленный остаток сгорает в полночь UTC, предупреждаем.
  async function handleBuyBattles(mode) {
    const msgKey = mode === 'pvp' ? 'confirm.buyBattlesMsgPvp' : 'confirm.buyBattlesMsg';
    if (!(await confirm({ title: t('confirm.buyBattlesTitle'), message: t(msgKey), confirmLabel: t('confirm.buyBattlesOk') }))) return;
    try {
      const data = await api('/api/battle/buy-energy', { userId, mode });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handleFuse(heroUid, opts = {}) {
    if (!(await confirm({ title: t('confirm.fuseTitle'), message: t('confirm.fuseMsg'), confirmLabel: t('confirm.fuseOk') }))) return;
    try {
      const data = await api('/api/hero/fuse', { userId, heroUid, payDiamonds: !!opts.payDiamonds });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handleDestroy(templateId, amount) {
    if (!(await confirm({ title: t('confirm.destroyTitle'), message: t('confirm.destroyMsg', { n: amount }), confirmLabel: t('confirm.destroyOk') }))) return;
    try {
      const data = await api('/api/backpack/destroy', { userId, templateId, amount });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handleExpandBackpack() {
    if (!(await confirm({ title: t('confirm.expandTitle'), message: t('confirm.expandMsg'), confirmLabel: t('confirm.expandOk') }))) return;
    try {
      const data = await api('/api/backpack/expand', { userId });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handlePve(focusTargetName, floor, battleId) {
    if (fightBusy) return;
    if (!battleTeam.length) { setError(t('errors.needBattleSquad')); return; }
    if (!battleId) { setError(t('errors.waitEnemy')); return; }
    setFightBusy(true);
    try {
      const data = await api('/api/battle/pve', { userId, focusTargetName, floor, battleId });
      trackGameEvent(userId, 'battle_complete', { mode: 'pve', floor, won: data.result?.winner === 'A' });
      setUser(data.user);
      setBattleResult(data.result);
      setBattleMeta(data.battleMeta || null);
      setBattleChestDrop(data.chestDrop || null);
      setBattleBossChestDrop(data.bossChestDrop || null);
      setBattleReward(data.reward || null);
      setBattleIsNewFloor(!!data.isNewFloor);
      setPvpOutcome(null);
      setBattleCombatReport(data.combatReport || null);
      setBattleTeamSnapshot(data.teamSnapshot || null);
      setOpponentName('');
      if (data.result?.winner === 'A' && onboardingStep === 1) {
        trackGameEvent(userId, 'onboarding_action', { action: 'first_battle_win' });
        setOnboardingStep(2);
        advanceTutorialServer();
      } else if (data.result?.winner === 'A' && onboardingStep === 3) {
        trackGameEvent(userId, 'onboarding_action', { action: 'second_battle_win' });
        advanceTutorialServer();
        finishOnboarding();
      }
    } catch (e) { setError(normalizeAppError(e, t)); }
    finally { setFightBusy(false); }
  }

  async function handlePvp(pvpSessionId) {
    if (fightBusy) return;
    if (!battleTeam.length) { setError(t('errors.needBattleSquad')); return; }
    if (!pvpSessionId) { setError(t('errors.waitOpponent')); return; }
    setFightBusy(true);
    try {
      // noStorageRetry: сессия боя одноразовая — автоповтор давал «бой уже завершён».
      const data = await api('/api/battle/pvp', { userId, pvpSessionId }, { noStorageRetry: true });
      trackGameEvent(userId, 'battle_complete', { mode: 'pvp', won: data.result?.winner === 'A' });
      setUser(data.user);
      setBattleResult(data.result);
      setBattleMeta(data.battleMeta || null);
      setBattleReward(data.reward || null);
      // 1.9.37: слава за победу приезжает отдельным полем — кладём её рядом с
      // рейтингом, иначе экран итогов о ней вообще не знал (жалоба владельца:
      // «при победе не показывает, что игрок получил славу»).
      setPvpOutcome(data.pvpOutcome ? { ...data.pvpOutcome, gloryGained: data.gloryGained || 0 } : null);
      setBattleIsNewFloor(false);
      setBattleChestDrop(null);
      setBattleBossChestDrop(null);
      setBattleCombatReport(data.combatReport || null);
      setBattleTeamSnapshot(data.teamSnapshot || null);
      setOpponentName(data.opponentName);
    } catch (e) { setError(normalizeAppError(e, t)); }
    finally { setFightBusy(false); }
  }

  async function handleDailyClaim() {
    if (!user || dailyClaimBusy) return;
    setDailyClaimBusy(true);
    try {
      const data = await withUserRetry(() => api('/api/daily/claim', { userId }));
      setUser(data.user);
      setShowDaily(false);
    } catch (e) { setError(normalizeAppError(e, t)); }
    finally { setDailyClaimBusy(false); }
  }

  async function handleMapBattle(worldIdx, stageIdx) {
    // Гейт как у handlePve/handleTowerFight: двойной клик не должен плодить
    // параллельные бои одного этапа (сервер и так отклонит второй, но лишний
    // запрос и ошибка-тост игроку не нужны).
    if (fightBusy) return;
    if (!battleTeam.length) { setError(t('errors.needBattleSquad')); return; }

    setMapContext({ worldIdx, stageIdx });
    setFightBusy(true);
    try {
      const preview = await api('/api/battle/pve-preview', { userId, worldIdx, stageIdx });
      const data = await api('/api/battle/pve', { userId, worldIdx, stageIdx, battleId: preview.battleId });
      setUser(data.user);
      setMapBattleResult(data.result);
      // 1.9.39 (жалоба владельца: «в карте не показывает нанесённый урон и
      // награды»). Сервер всё это присылает, но карта раньше брала из ответа
      // только result и battleMeta, а остальное выбрасывала — экран победы
      // оставался пустым. Награду и дропы кладём в meta: она и так доезжает
      // до экрана боя, отдельную проводку заводить незачем.
      setMapBattleMeta({
        ...(data.battleMeta || {}),
        reward: data.reward || null,
        chestDrop: data.chestDrop || null,
        bossChestDrop: data.bossChestDrop || null,
        materialDrop: data.materialDrop || null,
        temperCoreDrop: data.temperCoreDrop || null,
        // 1.9.71: руны перековки со второй карты — показываем в итоге боя.
        reforgeRuneDrop: data.reforgeRuneDrop || 0,
        bloodRubiesDrop: data.bloodRubiesDrop || 0,
      });

      if (data.result.winner === 'A' && stageIdx === 9) {
        try {
          const shardData = await api('/api/shards/claim-boss', {
            userId,
            worldIdx,
            battleId: preview.battleId,
          });
          setUser(shardData.user);
          setShardResult(shardData);
        } catch { /* shard already claimed or event missing */ }
      }
    } catch (e) { setError(normalizeAppError(e, t)); }
    finally { setFightBusy(false); }
  }

  function resetMapBattle() {
    setMapBattleResult(null);
    setMapBattleMeta(null);
    setMapContext(null);
  }

  // ── Башня ──
  async function handleTowerFight(floor, focusTargetName, battleId) {
    if (fightBusy) return;
    if (!battleTeam.length) { setError(t('errors.needBattleSquad')); return; }
    if (!battleId) { setError(t('errors.waitEnemy')); return; }
    setTowerFightError(null);
    setFightBusy(true);
    try {
      const data = await api('/api/tower/fight', { userId, floor, focusTargetName, battleId });
      setUser(data.user);
      setTowerResult(data);
      setTowerFightError(null);
    } catch (e) {
      if (e?.code === 'BATTLE_SESSION_INVALID' || e?.code === 'BATTLE_SESSION_EXPIRED') {
        setTowerFightError({ code: e.code, message: e.message, meta: e.meta || null });
        return;
      }
      // 1.9.39: «invalid or locked tower floor» означает, что клиент и сервер
      // разошлись в номере этажа. Корень — гонка ответов (см.
      // utils/applyUserUpdate.js), но игроков, уже застрявших с прошлым
      // снимком, надо вылечить без переустановки: подтягиваем свежий профиль,
      // и правильный этаж подставляется сам.
      if (e?.code === 'TOWER_FLOOR_INVALID') {
        try {
          const fresh = await api(`/api/user/${userId}`);
          if (fresh?.user) setUser(fresh.user);
        } catch { /* показываем исходную ошибку ниже */ }
      }
      setError(normalizeAppError(e, t));
    }
    finally { setFightBusy(false); }
  }
  function resetTowerResult() {
    setTowerResult(null);
    setTowerFightError(null);
  }

  // ── Территория ──
  // squadIndex — какой из трёх отрядов идёт в шахту и остаётся там добывать.
  async function territoryAttack(slotKey, resType, slotIndex, squadIndex = 0) {
    if (territoryAttackBusy) return;
    setTerritoryAttackBusy(true);
    setError('');
    try {
      const preview = await api('/api/territory/attack-preview', { userId, slotKey, resType, slotIndex, squadIndex });
      const data = await api('/api/territory/attack', {
        userId, slotKey, resType, slotIndex, squadIndex, battleId: preview.battleId,
      });
      setUser(data.user);
      setTerritoryBattleResult(data.result);
      setTerritoryBattleMeta(data.battleMeta || { mode: 'territory', resType, slotIndex, captured: data.captured });
    } catch (e) { setError(normalizeAppError(e, t)); }
    finally { setTerritoryAttackBusy(false); }
  }

  function resetTerritoryBattle() {
    setTerritoryBattleResult(null);
    setTerritoryBattleMeta(null);
  }

  async function territoryCollect(slotKey) {
    try {
      const data = await api('/api/territory/collect', { userId, slotKey });
      setUser(data.user);
    } catch (e) {
      const msg = normalizeAppError(e, t);
      setError(msg);
      return msg;
    }
  }

  async function territoryCollectAll() {
    try {
      const data = await api('/api/territory/collect-all', { userId });
      setUser(data.user);
    } catch (e) {
      const isMissingRoute = e?.status === 404
        && (e?.message?.includes('collect-all') || e?.meta?.error === 'API route not found');
      if (isMissingRoute && user?.territory) {
        const keys = Object.entries(user.territory)
          .filter(([, slot]) => slot?.claimed)
          .map(([key]) => key);
        for (const key of keys) {
          try {
            const data = await api('/api/territory/collect', { userId, slotKey: key });
            setUser(data.user);
          } catch (inner) {
            setError(normalizeAppError(inner, t));
            return;
          }
        }
        return;
      }
      const msg = normalizeAppError(e, t);
      setError(msg);
      return msg;
    }
  }

  // Досрочный отзыв отряда сжигает часть добытого — предупреждаем и называем
  // точные цифры до того, как игрок нажмёт «забрать».
  async function territoryRelease(slotKey, warn = null) {
    if (warn) {
      const ok = await confirm({
        title: t('confirm.recallTitle'),
        message: t('confirm.recallMsg', { pct: warn.penaltyPct, lost: warn.lost, keep: warn.keep }),
        confirmLabel: t('confirm.recallOk'),
      });
      if (!ok) return;
    }
    try {
      const data = await api('/api/territory/release', { userId, slotKey });
      setUser(data.user);
    } catch(e) {
      const msg = normalizeAppError(e, t);
      setError(msg);
      return msg;
    }
  }

  async function territoryExpand(resType) {
    try {
      const data = await api('/api/territory/expand', { userId, resType });
      setUser(data.user);
    } catch(e) { setError(normalizeAppError(e, t)); }
  }


  async function handleMaterialCraft(recipe) {
    try {
      const data = await api('/api/craft/material', { userId, recipeId: recipe.id });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e;
    }
  }

  async function handleUseCrafted(itemId) {
    try {
      const data = await api('/api/crafted/use', { userId, itemId });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e;
    }
  }

  // 1.9.0: ковка случайного предмета «1 из 3» на экране-алтаре. Показ награды
  // (setCraftReveal) остаётся за вызывающим — сначала докручивается барабан,
  // потом открывается карточка выпавшего предмета.
  async function handleCraftRandom(slot, rarity, useLuckStone = false) {
    try {
      const data = await api('/api/equipment/craft-random', { userId, slot, rarity, useLuckStone });
      setUser(data.user);
      setError('');
      return data;
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e;
    }
  }

  function revealCraftedItem(item) {
    if (item) setCraftReveal(item);
  }

  async function handleSellEquip(item) {
    if (!(await confirm({ title: t('confirm.sellTitle'), message: t('confirm.sellMsg', { name: item?.name || '' }), confirmLabel: t('confirm.sellOk') }))) return;
    try {
      // 1.9.71: сервер ждёт ключ ЭКЗЕМПЛЯРА (itemUid). recipeId шлём следом —
      // он остаётся понятным фолбэком для профилей до миграции.
      const data = await api('/api/equipment/sell', {
        userId,
        itemId: item.itemUid || item.id,
        recipeId: item.recipeId || item.id,
      });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e;
    }
  }
  return { startExpedition, claimExpedition, claimQuest, claimReturningQuest, handleSummon, handleGoldSummon, handleBuyGoldCard, handleLevelUp, handleSkillUp, handleStatUpgrade, handleHeroReset, handleStarUp, handleBuyBattles, handleFuse, handleDestroy, handleExpandBackpack, handlePve, handlePvp, handleDailyClaim, handleMapBattle, resetMapBattle, handleTowerFight, resetTowerResult, territoryAttack, resetTerritoryBattle, territoryCollect, territoryCollectAll, territoryRelease, territoryExpand, handleMaterialCraft, handleUseCrafted, handleCraftRandom, revealCraftedItem, handleSellEquip };
}
