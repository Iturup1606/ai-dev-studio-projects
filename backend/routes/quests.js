const { DAILY_REWARDS, DAILY_QUEST_DEFS, ensureDailyQuests } = require('../daily-quests');
const { claimReturningQuest } = require('../returning-quests');
const activity = require('../daily-activity');
const seasonPass = require('../season-pass');

function registerQuestRoutes(app, deps) {
  const {
    users,
    ac,
    publicState,
    saveDataToDisk,
    applyPassiveIncome,
    scaleRewardsByAccountTalents,
    rollBloodRubyDrop,
    addBloodRubies,
    ensureAccountExpertise,
    getResearchEffect,
    capRewardCrystals,
  } = deps;

  /**
   * Награда порога шкалы дневной активности. Идемпотентна: порог помечается
   * журналом (markActivityClaimed) ДО начисления, поэтому двойной клик и повтор
   * запроса не выдают её второй раз.
   */
  app.post('/api/quests/activity/claim', (req, res) => {
    const { userId, milestone } = req.body || {};
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const lock = ac.assertActionAllowed(user, 'rewards');
    if (!lock.ok) return res.status(403).json(lock);
    applyPassiveIncome(user);

    const dq = ensureDailyQuests(user);
    const def = activity.milestoneFor(milestone);
    if (!def) return res.status(400).json({ error: 'Неизвестный порог активности', code: 'ACTIVITY_UNKNOWN' });
    if (!activity.markActivityClaimed(dq, def.points)) {
      return res.status(400).json({
        error: 'Порог ещё не открыт или награда уже получена',
        code: 'ACTIVITY_UNAVAILABLE',
      });
    }

    const requestId = req.securityContext?.requestId;
    ensureAccountExpertise(user);
    const reward = scaleRewardsByAccountTalents({ ...def.reward }, user.expertise);
    if (reward.crystals) reward.crystals = capRewardCrystals(user, reward.crystals);
    ac.applyResourceChange(user, reward, {
      actionType: 'daily_activity_claim',
      requestId,
      meta: { milestone: def.points },
    });
    // Материалы порога выдаём отдельно: они не ресурсы и не идут через ledger.
    const materials = [];
    if (def.materials && deps.addMaterial && deps.pickMaterialsByRarity) {
      for (const id of deps.pickMaterialsByRarity(def.materials, `activity_${dq.date}_${def.points}_${user.id}`)) {
        deps.addMaterial(user, id, 1);
        materials.push(id);
      }
    }
    ac.runAntiAbuseChecks(user, 'reward', req, { activityMilestone: def.points });
    saveDataToDisk();
    res.json({
      milestone: def.points,
      reward,
      materials,
      activity: activity.publicActivity(dq),
      user: publicState(user),
    });
  });

  app.post('/api/quests/claim', (req, res) => {
    const { userId, questId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const lock = ac.assertActionAllowed(user, 'rewards');
    if (!lock.ok) return res.status(403).json(lock);
    applyPassiveIncome(user);

    const def = DAILY_QUEST_DEFS.find((q) => q.id === questId);
    if (!def) return res.status(400).json({ error: 'Неизвестное задание' });
    const dq = ensureDailyQuests(user);
    if (dq.claimed.includes(questId)) return res.status(400).json({ error: 'Награда уже получена' });
    if ((dq.progress[def.metric] || 0) < def.target) {
      return res.status(400).json({ error: 'Задание ещё не выполнено' });
    }

    const dayKey = dq.date || new Date().toISOString().slice(0, 10);
    const claimId = `quest_${questId}_${dayKey}`;
    const dup = ac.assertNotClaimed(user, 'quest', claimId);
    if (!dup.ok) return res.status(400).json(dup);

    dq.claimed.push(questId);
    // Шкала дневной активности (1.9.16): очки идут за ЗАБРАННОЕ задание —
    // прогресс без получения награды шкалу не двигает.
    activity.addActivityPoints(dq);
    // Опыт сезонного пропуска (1.9.28): 50 XP за задание и разовые 150 за
    // пятое из семи за день. Оба источника заданы спекой пакета.
    seasonPass.addSeasonPassXp(user, 'dailyQuest');
    if (dq.claimed.length >= 5) seasonPass.addSeasonPassXp(user, 'dailyFive');
    const requestId = req.securityContext?.requestId;
    ensureAccountExpertise(user);
    const scaledReward = scaleRewardsByAccountTalents(def.reward, user.expertise);
    if (scaledReward.crystals) {
      scaledReward.crystals = capRewardCrystals(user, scaledReward.crystals);
    }
    ac.applyResourceChange(user, scaledReward, {
      actionType: 'quest_claim',
      requestId,
      meta: { questId, claimId },
    });
    const bloodRubiesDrop = rollBloodRubyDrop('daily_quest', user.expertise);
    if (bloodRubiesDrop > 0) addBloodRubies(user, bloodRubiesDrop, 'daily_quest');
    ac.recordClaim(user, 'quest', claimId, { requestId });
    ac.runAntiAbuseChecks(user, 'reward', req, { questId });
    if (deps.awardAllianceGlory) deps.awardAllianceGlory(user, 'daily_quest');
    saveDataToDisk();
    res.json({ questId, reward: scaledReward, bloodRubiesDrop, user: publicState(user) });
  });

  app.post('/api/daily/claim', (req, res) => {
    const { userId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const lock = ac.assertActionAllowed(user, 'rewards');
    if (!lock.ok) return res.status(403).json(lock);
    if (user.dailyClaimedToday) return res.status(400).json({ error: 'already claimed today' });
    if ((user.loginStreak || 0) < 1) {
      return res.status(400).json({
        error: 'daily_claim_requires_login',
        message: 'Сначала войдите в игру',
      });
    }

    const dayKey = new Date().toISOString().slice(0, 10);
    const claimId = `daily_${dayKey}`;
    const dup = ac.assertNotClaimed(user, 'daily', claimId);
    if (!dup.ok) return res.status(400).json(dup);

    const dayIdx = ((user.loginStreak || 1) - 1) % 7;
    const reward = DAILY_REWARDS[dayIdx];
    const fortuneBonus = getResearchEffect(user, 'fortune');
    const bonusCrystals = Math.round(reward.crystals * (1 + fortuneBonus));
    const requestId = req.securityContext?.requestId;
    ensureAccountExpertise(user);

    const scaledDailyReward = scaleRewardsByAccountTalents({
      gold: reward.gold,
      wood: reward.wood,
      stone: reward.stone,
      crystals: bonusCrystals,
    }, user.expertise);
    if (scaledDailyReward.crystals) {
      scaledDailyReward.crystals = capRewardCrystals(user, scaledDailyReward.crystals);
    }
    ac.applyResourceChange(user, scaledDailyReward, {
      actionType: 'daily_claim',
      requestId,
      meta: { dayKey, dayIdx, claimId },
    });

    const bloodRubiesDrop = rollBloodRubyDrop('daily_login', user.expertise);
    if (bloodRubiesDrop > 0) addBloodRubies(user, bloodRubiesDrop, 'daily_login');

    user.dailyClaimedToday = true;
    ac.recordClaim(user, 'daily', claimId, { requestId });
    ac.runAntiAbuseChecks(user, 'reward', req, { claimId });

    saveDataToDisk();
    res.json({
      reward: { ...reward, crystals: scaledDailyReward.crystals || 0 },
      bloodRubiesDrop,
      claimId,
      user: publicState(user),
    });
  });

  app.post('/api/tutorial/advance', (req, res) => {
    const { userId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    if (user.tutorialStep == null) user.tutorialStep = 0;
    if (user.tutorialStep >= 0 && user.tutorialStep < 4) user.tutorialStep += 1;
    if (user.tutorialStep >= 4) user.tutorialCompletedAt = user.tutorialCompletedAt || Date.now();
    saveDataToDisk();
    res.json({ user: publicState(user) });
  });

  app.post('/api/tutorial/skip', (req, res) => {
    const { userId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    user.tutorialStep = -1;
    user.tutorialSkippedAt = Date.now();
    saveDataToDisk();
    res.json({ user: publicState(user) });
  });

  app.post('/api/returning/claim', (req, res) => {
    const { userId, questId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const lock = ac.assertActionAllowed(user, 'rewards');
    if (!lock.ok) return res.status(403).json(lock);
    const result = claimReturningQuest(user, questId);
    if (!result.ok) return res.status(400).json({ error: result.error });
    const claimId = `returning_${result.campaignId}_${questId}`;
    const duplicate = ac.assertNotClaimed(user, 'returning', claimId);
    if (!duplicate.ok) return res.status(400).json(duplicate);
    ac.applyResourceChange(user, result.reward, {
      actionType: 'returning_quest_claim',
      requestId: req.securityContext?.requestId,
      meta: { questId, campaignId: result.campaignId },
    });
    ac.recordClaim(user, 'returning', claimId, { requestId: req.securityContext?.requestId });
    saveDataToDisk();
    return res.json({ reward: result.reward, user: publicState(user) });
  });
}

module.exports = { registerQuestRoutes };
