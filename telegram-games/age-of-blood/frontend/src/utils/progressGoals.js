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
export function computeProgressGoals({ user, activeSquad, t = (k) => k }) {
  const stats = computeCampaignStats(user);
  if (!user) return { primary: null, secondary: [], stats };

  const goals = [];
  const squad = squadFilled(activeSquad);
  const heroes = user.heroes || [];
  const quests = user.dailyQuests || [];

  if (!user.dailyClaimedToday && (user.loginStreak || 0) >= 1) {
    goals.push({
      id: 'daily_login',
      kind: 'daily',
      priority: 100,
      title: t('progressGoals.goal.dailyTitle'),
      hint: t('progressGoals.goal.dailyHint', { n: stats.loginStreak }),
      icon: '📅',
      progress: 0,
      progressLabel: t('progressGoals.goal.dailyProgress'),
      tab: 'home',
      subView: null,
      cta: t('progressGoals.goal.dailyCta'),
      action: 'daily_claim',
      pulse: true,
    });
  }

  const claimable = firstClaimableQuest(quests);
  if (claimable) {
    goals.push({
      id: `quest_claim_${claimable.id}`,
      kind: 'quest',
      priority: 90,
      title: t('progressGoals.goal.questClaimTitle'),
      hint: claimable.title,
      icon: claimable.icon || '🎯',
      progress: 100,
      progressLabel: t('progressGoals.goal.questReady'),
      tab: 'events',
      subView: null,
      cta: t('progressGoals.goal.questClaimCta'),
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
      title: t('progressGoals.goal.squadTitle'),
      hint: t('progressGoals.goal.squadHint'),
      icon: '🛡️',
      progress: Math.round((squad / Math.min(3, heroes.length)) * 100),
      progressLabel: `${squad}/3`,
      tab: 'heroes',
      subView: null,
      cta: t('progressGoals.goal.squadCta'),
    });
  }

  if (squad >= 1 && stats.pveNext > 0) {
    goals.push({
      id: 'pve_next_floor',
      kind: 'campaign',
      priority: 80,
      title: t('progressGoals.goal.pveTitle', { n: stats.pveNext }),
      hint: stats.pveFloor > 0 ? t('progressGoals.goal.pveHintDone', { n: stats.pveFloor }) : t('progressGoals.goal.pveHintFirst'),
      icon: '👹',
      progress: stats.pveFloor > 0 ? Math.min(100, Math.round((stats.pveFloor % 10) / 10 * 100)) : 5,
      progressLabel: t('progressGoals.goal.pveProgress', { n: stats.pveNext }),
      tab: 'battle',
      subView: null,
      cta: t('progressGoals.goal.pveCta'),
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
      hint: t('progressGoals.goal.questActiveHint'),
      icon: activeQuest.icon || '📋',
      progress: pct,
      progressLabel: `${activeQuest.progress}/${activeQuest.target}`,
      tab: 'events',
      subView: null,
      cta: t('progressGoals.goal.questCta'),
    });
  }

  if (stats.towerNext > stats.towerFloor && squad >= 1) {
    goals.push({
      id: 'tower_next',
      kind: 'tower',
      priority: 45,
      title: t('progressGoals.goal.towerTitle', { n: stats.towerNext }),
      hint: stats.towerFloor > 0 ? t('progressGoals.goal.towerHintRec', { n: stats.towerFloor }) : t('progressGoals.goal.towerHintStart'),
      icon: '🗼',
      progress: stats.towerFloor > 0 ? Math.min(100, (stats.towerFloor % 10) * 10) : 0,
      progressLabel: t('progressGoals.goal.towerProgress', { n: stats.towerNext }),
      tab: 'battle',
      subView: null,
      cta: t('progressGoals.goal.towerCta'),
    });
  }

  if (heroes.length < 3) {
    goals.push({
      id: 'summon_heroes',
      kind: 'summon',
      priority: 40,
      title: t('progressGoals.goal.summonTitle'),
      hint: t('progressGoals.goal.summonHint', { n: heroes.length }),
      icon: '✨',
      progress: Math.min(100, Math.round((heroes.length / 5) * 100)),
      progressLabel: t('progressGoals.goal.summonProgress', { n: heroes.length }),
      tab: 'castle',
      subView: 'altar',
      cta: t('progressGoals.goal.summonCta'),
    });
  }

  if (stats.arenaEnergy > 0 && squad >= 1) {
    goals.push({
      id: 'pvp_arena',
      kind: 'pvp',
      priority: 35,
      title: t('progressGoals.goal.pvpTitle'),
      hint: t('progressGoals.goal.pvpHint', { rating: stats.arenaRating ?? 1000, energy: stats.arenaEnergy, max: stats.arenaEnergyMax }),
      icon: '🏆',
      progress: Math.round((stats.arenaEnergy / stats.arenaEnergyMax) * 100),
      progressLabel: t('progressGoals.goal.pvpProgress', { energy: stats.arenaEnergy }),
      tab: 'battle',
      subView: null,
      cta: t('progressGoals.goal.pvpCta'),
    });
  }

  if (user.season?.combatModifier?.name) {
    goals.push({
      id: 'season_modifier',
      kind: 'pvp',
      priority: 32,
      title: t('progressGoals.goal.seasonTitle', { name: user.season.combatModifier.name }),
      hint: user.season.combatModifier.icon
        ? t('progressGoals.goal.seasonHintIcon', { icon: user.season.combatModifier.icon })
        : t('progressGoals.goal.seasonHintPlain'),
      icon: user.season.combatModifier.icon || '🏆',
      progress: 100,
      progressLabel: t('progressGoals.goal.seasonActive'),
      tab: 'battle',
      subView: null,
      cta: t('progressGoals.goal.seasonCta'),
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
      title: t('progressGoals.goal.skillTitle'),
      hint: t('progressGoals.goal.skillHint', { n: crystals }),
      icon: '📘',
      progress: Math.min(100, Math.round((crystals / 500) * 100)),
      progressLabel: t('progressGoals.goal.skillProgress', { n: crystals }),
      tab: 'heroes',
      subView: null,
      cta: t('progressGoals.goal.skillCta'),
    });
  }

  if ((user.heroDust || 0) >= 1500) {
    goals.push({
      id: 'dust_exchange',
      kind: 'economy',
      priority: 38,
      title: t('progressGoals.goal.dustTitle'),
      hint: t('progressGoals.goal.dustHint'),
      icon: '✨',
      progress: Math.min(100, Math.round(((user.heroDust || 0) / 1800) * 100)),
      progressLabel: t('progressGoals.goal.dustProgress', { n: user.heroDust || 0 }),
      tab: 'castle',
      subView: 'forge',
      cta: t('progressGoals.goal.dustCta'),
    });
  }

  if (user.guildId) {
    goals.push({
      id: 'guild_boss',
      kind: 'guild',
      priority: 36,
      title: t('progressGoals.goal.guildTitle'),
      hint: t('progressGoals.goal.guildHint'),
      icon: '👹',
      progress: 50,
      progressLabel: t('progressGoals.goal.guildRaid'),
      tab: 'guild',
      subView: null,
      cta: t('progressGoals.goal.guildCta'),
    });
  }

  goals.push({
    id: 'castle_grow',
    kind: 'castle',
    priority: 10,
    title: t('progressGoals.goal.castleTitle'),
    hint: t('progressGoals.goal.castleHint', { level: user.castleLevel || 1, power: stats.power }),
    icon: '🏰',
    progress: Math.min(100, (user.castleLevel || 1) * 20),
    progressLabel: t('progressGoals.goal.castleProgress', { power: stats.power }),
    tab: 'castle',
    subView: null,
    cta: t('progressGoals.goal.castleCta'),
  });

  goals.sort((a, b) => b.priority - a.priority);
  const primary = goals[0] || null;
  const secondary = goals.slice(1, 3);

  return { primary, secondary, stats };
}
