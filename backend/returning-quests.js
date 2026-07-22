/** Seven-day catch-up chain for players returning after a 2–7 day break. */

const RETURNING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const RETURNING_MIN_AWAY_MS = 2 * 24 * 60 * 60 * 1000;
const RETURNING_MAX_AWAY_MS = 7 * 24 * 60 * 60 * 1000;

const RETURNING_QUESTS = Object.freeze([
  { id: 'return_login', metric: 'returnLogins', target: 1, reward: { gold: 12000, wood: 5000, stone: 4000 } },
  { id: 'return_battles', metric: 'battles', target: 3, reward: { gold: 18000, crystals: 8 } },
  { id: 'return_levelup', metric: 'heroLevelUps', target: 1, reward: { gold: 14000, heroDust: 25 } },
  { id: 'return_collect', metric: 'territoryCollects', target: 1, reward: { wood: 9000, stone: 7000, iron: 3000 } },
  { id: 'return_finish', metric: 'returnCompleted', target: 4, reward: { crystals: 20, summonCards: 1 } },
]);

function startReturningCampaign(user, { now = Date.now(), awayMs = 0 } = {}) {
  if (!user || awayMs < RETURNING_MIN_AWAY_MS || awayMs > RETURNING_MAX_AWAY_MS) return null;
  const existing = user.returningCampaign;
  if (existing && existing.expiresAt > now) return existing;
  const campaignId = `${user.gameSeasonId || 'season'}:${new Date(now).toISOString().slice(0, 10)}`;
  if (user.lastReturningCampaignId === campaignId) return null;
  user.returningCampaign = {
    id: campaignId,
    startedAt: now,
    expiresAt: now + RETURNING_WINDOW_MS,
    awayDays: Math.max(2, Math.round(awayMs / 86400000)),
    progress: { returnLogins: 1 },
    claimed: [],
  };
  user.lastReturningCampaignId = campaignId;
  return user.returningCampaign;
}

function activeReturningCampaign(user, now = Date.now()) {
  const campaign = user?.returningCampaign;
  if (!campaign || campaign.expiresAt <= now) return null;
  return campaign;
}

function returningQuestProgress(user, metric, amount = 1, now = Date.now()) {
  const campaign = activeReturningCampaign(user, now);
  if (!campaign) return;
  campaign.progress[metric] = (campaign.progress[metric] || 0) + amount;
}

function publicReturningCampaign(user, now = Date.now()) {
  const campaign = activeReturningCampaign(user, now);
  if (!campaign) return null;
  const completedBeforeFinal = RETURNING_QUESTS.slice(0, 4).filter((quest) =>
    (campaign.progress[quest.metric] || 0) >= quest.target).length;
  campaign.progress.returnCompleted = completedBeforeFinal;
  return {
    id: campaign.id,
    awayDays: campaign.awayDays,
    expiresAt: campaign.expiresAt,
    quests: RETURNING_QUESTS.map((quest) => {
      const progress = Math.min(campaign.progress[quest.metric] || 0, quest.target);
      const claimed = campaign.claimed.includes(quest.id);
      return { ...quest, progress, claimed, claimable: progress >= quest.target && !claimed };
    }),
  };
}

function claimReturningQuest(user, questId, now = Date.now()) {
  const campaign = activeReturningCampaign(user, now);
  if (!campaign) return { ok: false, error: 'return_campaign_inactive' };
  const quest = RETURNING_QUESTS.find((row) => row.id === questId);
  if (!quest) return { ok: false, error: 'return_quest_unknown' };
  publicReturningCampaign(user, now);
  if (campaign.claimed.includes(questId)) return { ok: false, error: 'return_quest_claimed' };
  if ((campaign.progress[quest.metric] || 0) < quest.target) return { ok: false, error: 'return_quest_incomplete' };
  campaign.claimed.push(questId);
  return { ok: true, reward: { ...quest.reward }, campaignId: campaign.id };
}

module.exports = {
  RETURNING_QUESTS,
  RETURNING_MIN_AWAY_MS,
  RETURNING_MAX_AWAY_MS,
  startReturningCampaign,
  returningQuestProgress,
  publicReturningCampaign,
  claimReturningQuest,
};
