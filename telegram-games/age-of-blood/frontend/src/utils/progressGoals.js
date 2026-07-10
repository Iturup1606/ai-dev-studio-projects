/**
 * Вычисление целей прогресса для UX «что делать дальше» (этап 2).
 * Только отображение — награды и проверки остаются на backend.
 */

export function computeCampaignStats(user) {
  if (!user) return null;
  const quests = user.dailyQuests || [];
  const done = quests.filter((q) => q.claimed).length;
  const claimable = quests.filter((q) => q.claimable).length;
  return {
    pveFloor: user.pveTier || 0,
    pveNext: (user.pveTier || 0) + 1,
    towerFloor: user.towerFloor || 0,
    towerNext: (user.towerFloor || 0) + 1,
    power: user.power || 0,
    wins: user.wins || 0,
    arenaEnergy: user.arenaEnergy ?? 0,
    arenaEnergyMax: user.arenaEnergyMax ?? 12,
    arenaRating: user.arenaRating ?? user.season?.arenaRating ?? 1000,
    seasonPoints: user.season?.points ?? 0,
    questsDone: done,
    questsTotal: quests.length,
    questsClaimable: claimable,
    loginStreak: user.loginStreak || 0,
    dailyClaimed: !!user.dailyClaimedToday,
  };
}

function squadFilled(activeSquad) {
  return (activeSquad || []).filter(Boolean).length;
}

function firstClaimableQuest(quests) {
  return (quests || []).find((q) => q.claimable && !q.claimed);
}

function bestActiveQuest(quests) {
  const active = (quests || []).filter((q) => !q.claimed && !q.claimable);
  if (!active.length) return null;
  return active.sort((a, b) => (b.progress / b.target) - (a.progress / a.target))[0];
}

/**
 * @returns {{ primary: object|null, secondary: object[], stats: object|null }}
 */
export function computeProgressGoals({ user, activeSquad }) {
  const stats = computeCampaignStats(user);
  if (!user) return { primary: null, secondary: [], stats };

  const goals = [];
  const squad = squadFilled(activeSquad);
  const heroes = user.heroes || [];
  const quests = user.dailyQuests || [];

  if (!user.dailyClaimedToday && (user.loginStreak || 0) >= 2) {
    goals.push({
      id: 'daily_login',
      kind: 'daily',
      priority: 100,
      title: 'Ежедневная награда',
      hint: `Стрик входа: ${stats.loginStreak} дн.`,
      icon: '📅',
      progress: 0,
      progressLabel: 'Доступно',
      tab: 'home',
      subView: null,
      cta: 'Забрать',
      action: 'daily_claim',
      pulse: true,
    });
  } else if ((user.loginStreak || 0) === 1 && !user.dailyClaimedToday) {
    goals.push({
      id: 'daily_login_tomorrow',
      kind: 'daily',
      priority: 40,
      title: 'Ежедневный вход',
      hint: 'Награда откроется завтра — со 2-го дня',
      icon: '📅',
      progress: 0,
      progressLabel: 'День 1',
      tab: null,
      subView: null,
      cta: null,
      action: null,
    });
  }

  const claimable = firstClaimableQuest(quests);
  if (claimable) {
    goals.push({
      id: `quest_claim_${claimable.id}`,
      kind: 'quest',
      priority: 90,
      title: 'Забери награду задания',
      hint: claimable.title,
      icon: claimable.icon || '🎯',
      progress: 100,
      progressLabel: 'Готово',
      tab: 'events',
      subView: null,
      cta: 'Забрать',
      action: 'quest_claim',
      questId: claimable.id,
      pulse: true,
    });
  }

  if (heroes.length > 0 && squad < 1) {
    goals.push({
      id: 'fill_squad',
      kind: 'squad',
      priority: 85,
      title: 'Собери отряд',
      hint: 'Выбери хотя бы одного героя для боя',
      icon: '🛡️',
      progress: Math.round((squad / Math.min(3, heroes.length)) * 100),
      progressLabel: `${squad}/3`,
      tab: 'battle',
      subView: null,
      cta: 'На арену',
    });
  }

  if (squad >= 1 && stats.pveNext > 0) {
    goals.push({
      id: 'pve_next_floor',
      kind: 'campaign',
      priority: 80,
      title: `Этаж монстров ${stats.pveNext}`,
      hint: stats.pveFloor > 0 ? `Пройдено: ${stats.pveFloor}` : 'Первый бой в подземелье',
      icon: '👹',
      progress: stats.pveFloor > 0 ? Math.min(100, Math.round((stats.pveFloor % 10) / 10 * 100)) : 5,
      progressLabel: `Этаж ${stats.pveNext}`,
      tab: 'battle',
      subView: null,
      cta: 'В бой',
    });
  }

  const activeQuest = bestActiveQuest(quests);
  if (activeQuest) {
    const pct = Math.round((activeQuest.progress / activeQuest.target) * 100);
    goals.push({
      id: `quest_${activeQuest.id}`,
      kind: 'quest',
      priority: 50 + pct * 0.3,
      title: activeQuest.title,
      hint: 'Ежедневное задание',
      icon: activeQuest.icon || '📋',
      progress: pct,
      progressLabel: `${activeQuest.progress}/${activeQuest.target}`,
      tab: 'events',
      subView: null,
      cta: 'Задания',
    });
  }

  if (stats.towerNext > stats.towerFloor && squad >= 1) {
    goals.push({
      id: 'tower_next',
      kind: 'tower',
      priority: 45,
      title: `Башня: этаж ${stats.towerNext}`,
      hint: stats.towerFloor > 0 ? `Рекорд: ${stats.towerFloor}` : 'Начни восхождение',
      icon: '🗼',
      progress: stats.towerFloor > 0 ? Math.min(100, (stats.towerFloor % 10) * 10) : 0,
      progressLabel: `Этаж ${stats.towerNext}`,
      tab: 'battle',
      subView: null,
      cta: 'Башня',
    });
  }

  if (heroes.length < 3) {
    goals.push({
      id: 'summon_heroes',
      kind: 'summon',
      priority: 40,
      title: 'Призови героев',
      hint: `${heroes.length} из 3+ в отряде`,
      icon: '✨',
      progress: Math.min(100, Math.round((heroes.length / 5) * 100)),
      progressLabel: `${heroes.length} героев`,
      tab: 'castle',
      subView: 'altar',
      cta: 'Алтарь',
    });
  }

  if (stats.arenaEnergy > 0 && squad >= 1) {
    goals.push({
      id: 'pvp_arena',
      kind: 'pvp',
      priority: 35,
      title: 'Арена PvP',
      hint: `Рейтинг ${stats.arenaRating ?? 1000} · ${stats.arenaEnergy}/${stats.arenaEnergyMax}⚡`,
      icon: '🏆',
      progress: Math.round((stats.arenaEnergy / stats.arenaEnergyMax) * 100),
      progressLabel: `${stats.arenaEnergy}⚡`,
      tab: 'battle',
      subView: null,
      cta: 'PvP',
    });
  }

  if (user.season?.combatModifier?.name) {
    goals.push({
      id: 'season_modifier',
      kind: 'pvp',
      priority: 32,
      title: `Сезон: ${user.season.combatModifier.name}`,
      hint: user.season.combatModifier.icon
        ? `${user.season.combatModifier.icon} Модификатор арены активен`
        : 'Бонус сезона влияет на PvP-бои',
      icon: user.season.combatModifier.icon || '🏆',
      progress: 100,
      progressLabel: 'Активно',
      tab: 'battle',
      subView: null,
      cta: 'Арена',
    });
  }

  const crystals = user.resources?.crystals ?? 0;
  const upgradeableHero = (user.heroes || []).find((h) =>
    (h.skills || []).some((s) => s.unlockLevel <= (h.level || 1) && (s.level || 0) < 5));
  if (upgradeableHero && crystals >= 400) {
    goals.push({
      id: 'upgrade_skill',
      kind: 'hero',
      priority: 42,
      title: 'Улучши навык героя',
      hint: `${crystals}💎 · можно за золото до 3 ур.`,
      icon: '📘',
      progress: Math.min(100, Math.round((crystals / 500) * 100)),
      progressLabel: `${crystals}💎`,
      tab: 'battle',
      subView: null,
      cta: 'Герои',
    });
  }

  if ((user.heroDust || 0) >= 1500) {
    goals.push({
      id: 'dust_exchange',
      kind: 'economy',
      priority: 38,
      title: 'Обмен пыли героев',
      hint: 'Раз в неделю: золото, кристаллы и карта призыва',
      icon: '✨',
      progress: Math.min(100, Math.round(((user.heroDust || 0) / 1800) * 100)),
      progressLabel: `${user.heroDust || 0} пыли`,
      tab: 'castle',
      subView: 'forge',
      cta: 'Кузница',
    });
  }

  if (user.guildId) {
    goals.push({
      id: 'guild_boss',
      kind: 'guild',
      priority: 36,
      title: 'Удар по боссу гильдии',
      hint: 'Совместный рейд — награда всей гильдии',
      icon: '👹',
      progress: 50,
      progressLabel: 'Рейд',
      tab: 'profile',
      subView: null,
      cta: 'Гильдия',
    });
  }

  goals.push({
    id: 'castle_grow',
    kind: 'castle',
    priority: 10,
    title: 'Развивай замок',
    hint: `Замок ур. ${user.castleLevel || 1} · мощь ${stats.power}`,
    icon: '🏰',
    progress: Math.min(100, (user.castleLevel || 1) * 20),
    progressLabel: `Мощь ${stats.power}`,
    tab: 'castle',
    subView: null,
    cta: 'Замок',
  });

  goals.sort((a, b) => b.priority - a.priority);
  const primary = goals[0] || null;
  const secondary = goals.slice(1, 3);

  return { primary, secondary, stats };
}
