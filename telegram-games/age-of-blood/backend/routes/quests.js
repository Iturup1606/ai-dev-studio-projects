const { DAILY_REWARDS, DAILY_QUEST_DEFS, ensureDailyQuests } = require('../daily-quests');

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
    const requestId = req.securityContext?.requestId;
    ensureAccountExpertise(user);
    const scaledReward = scaleRewardsByAccountTalents(def.reward, user.expertise);
    if (scaledReward.crystals) {
      scaledReward.crystals = capRewardCrystals(user, scaledReward.crystals, 'quests');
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
    if ((user.loginStreak || 0) < 2) {
      return res.status(400).json({
        error: 'daily_claim_from_day_2',
        message: 'Награда за вход доступна со 2-го дня',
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
      scaledDailyReward.crystals = capRewardCrystals(user, scaledDailyReward.crystals, 'daily');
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
    if (user.tutorialStep >= 0 && user.tutorialStep < 5) user.tutorialStep += 1;
    saveDataToDisk();
    res.json({ user: publicState(user) });
  });

  app.post('/api/tutorial/skip', (req, res) => {
    const { userId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    user.tutorialStep = -1;
    saveDataToDisk();
    res.json({ user: publicState(user) });
  });
}

module.exports = { registerQuestRoutes };
