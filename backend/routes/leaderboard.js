const {
  buildPowerLeaderboard,
  buildFloorLeaderboard,
  buildProsperityLeaderboard,
  buildWinsLeaderboard,
  buildAphroditesLeaderboard,
  buildGuildLeaderboard,
} = require('../leaderboards');

const RANK_TIERS = [
  { id: 't1', minPower: 250, name: 'Бронзовый сундук', icon: '🥉', gold: 2000, crystals: 10 },
  { id: 't2', minPower: 750, name: 'Серебряный сундук', icon: '🥈', gold: 5000, crystals: 25 },
  { id: 't3', minPower: 1900, name: 'Золотой сундук', icon: '🥇', gold: 12000, crystals: 60 },
  { id: 't4', minPower: 4400, name: 'Сундук Героя', icon: '🏆', gold: 25000, crystals: 120 },
  { id: 't5', minPower: 8800, name: 'Сундук Легенды', icon: '👑', gold: 50000, crystals: 250 },
];

function registerLeaderboardRoutes(app, deps) {
  const {
    users,
    getGuilds,
    heroPower,
    ac,
    publicState,
    saveDataToDisk,
    storage,
  } = deps;

  // На KV in-memory `users` содержит только игроков текущего serverless-инстанса.
  // Собираем полную карту из KV-индекса и накрываем свежими in-memory копиями.
  async function allUsers() {
    try {
      const all = storage ? await storage.loadAllUsers() : null;
      if (all) return { ...all, ...users };
    } catch (e) {
      console.error('⚠️  loadAllUsers leaderboard:', e.message);
    }
    return users;
  }

  app.get('/api/leaderboard', async (req, res) => {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const leaderboard = buildPowerLeaderboard(await allUsers(), heroPower, limit);
    res.json({ leaderboard, mode: 'power' });
  });

  // Сезонный рейтинг застройки — главный зачёт 30-дневного сезона.
  app.get('/api/leaderboard/prosperity', async (req, res) => {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const leaderboard = buildProsperityLeaderboard(await allUsers(), limit);
    res.json({ leaderboard, mode: 'prosperity' });
  });

  app.get('/api/leaderboard/floors', async (req, res) => {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const leaderboard = buildFloorLeaderboard(await allUsers(), limit);
    res.json({ leaderboard, mode: 'floors' });
  });

  app.get('/api/leaderboard/wins', async (req, res) => {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const leaderboard = buildWinsLeaderboard(await allUsers(), limit);
    res.json({ leaderboard, mode: 'wins' });
  });

  app.get('/api/leaderboard/aphrodites', async (req, res) => {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const leaderboard = buildAphroditesLeaderboard(await allUsers(), limit);
    res.json({ leaderboard, mode: 'aphrodites' });
  });

  app.get('/api/leaderboard/guilds', async (req, res) => {
    const limit = Math.min(50, Math.max(10, parseInt(req.query.limit, 10) || 30));
    const guilds = getGuilds();
    const leaderboard = buildGuildLeaderboard(guilds, await allUsers(), heroPower, limit);
    res.json({ leaderboard, mode: 'guilds' });
  });

  app.get('/api/rank/tiers/:userId', (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const power = heroPower(user);
    const tiers = RANK_TIERS.map((t) => ({
      ...t,
      unlocked: power >= t.minPower,
      claimed: (user.claimedRankTiers || []).includes(t.id),
    }));
    res.json({ tiers, power });
  });

  app.post('/api/rank/claim', (req, res) => {
    const { userId, tierId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const lock = ac.assertActionAllowed(user, 'rewards');
    if (!lock.ok) return res.status(403).json(lock);

    const tier = RANK_TIERS.find((t) => t.id === tierId);
    if (!tier) return res.status(400).json({ error: 'unknown tier' });

    const power = heroPower(user);
    if (power < tier.minPower) return res.status(400).json({ error: 'power too low' });
    if ((user.claimedRankTiers || []).includes(tierId)) return res.status(400).json({ error: 'already claimed' });

    const dup = ac.assertNotClaimed(user, 'rank', tierId);
    if (!dup.ok) return res.status(400).json(dup);

    const requestId = req.securityContext?.requestId;
    user.claimedRankTiers = [...(user.claimedRankTiers || []), tierId];
    ac.applyResourceChange(user, { gold: tier.gold, crystals: tier.crystals }, {
      actionType: 'rank_claim',
      requestId,
      meta: { tierId },
    });
    ac.recordClaim(user, 'rank', tierId, { requestId });
    ac.runAntiAbuseChecks(user, 'reward', req, { tierId });

    saveDataToDisk();
    res.json({ tier, user: publicState(user) });
  });
}

module.exports = { registerLeaderboardRoutes, RANK_TIERS };
