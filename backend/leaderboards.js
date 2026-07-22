/**
 * Сборка таблиц лидеров (мощь, этажи, PvP, гильдии).
 */

function defaultMapProgress() {
  return { forest: 0, desert: -1, winter: -1 };
}

function mapStagesCleared(mapProgress) {
  const mp = mapProgress || defaultMapProgress();
  return Object.values(mp).reduce((sum, v) => sum + Math.max(0, (v ?? -1) + 1), 0);
}

function floorSortScore(user) {
  const tower = user.towerFloor || 0;
  const pve = user.pveTier || 0;
  const map = mapStagesCleared(user.mapProgress);
  return tower * 10000 + pve * 100 + map;
}

const { DEFAULT_LORD_AVATAR } = require('./hero-migration');
const { isTestAccount } = require('./guest-auth');

function effectiveLordAvatarId(user) {
  return user.lordAvatarTemplateId || user.heroes?.[0]?.templateId || DEFAULT_LORD_AVATAR;
}

function buildPowerLeaderboard(users, heroPowerFn, limit = 50) {
  const { displayLordName } = require('./lord-name');
  return Object.values(users)
    .filter((u) => (u.heroes || []).length > 0 && !isTestAccount(u.id))
    .map((u) => ({
      id: u.id,
      firstName: displayLordName(u),
      lordAvatarTemplateId: effectiveLordAvatarId(u),
      power: heroPowerFn(u),
      heroCount: (u.heroes || []).length,
      wins: u.wins || 0,
      losses: u.losses || 0,
    }))
    .sort((a, b) => b.power - a.power)
    .slice(0, limit)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}

/**
 * Рейтинг сезона по очкам процветания: кто быстрее отстроил город за 30 дней.
 * Очки считаются ИЗ уровней зданий, поэтому подделать их нельзя.
 */
function buildProsperityLeaderboard(users, limit = 50) {
  const { displayLordName } = require('./lord-name');
  const BP = require('./buildings-progression');
  return Object.values(users)
    .filter((u) => !isTestAccount(u.id))
    .map((u) => ({
      id: u.id,
      firstName: displayLordName(u),
      lordAvatarTemplateId: effectiveLordAvatarId(u),
      prosperity: BP.calcProsperity(u),
      castleLevel: u.castleLevel || 1,
      topBuildings: BP.BUILDING_IDS
        .map((id) => ({ id, level: BP.levelOf(u, id) }))
        .sort((x, y) => y.level - x.level)
        .slice(0, 3),
    }))
    .filter((row) => row.prosperity > 0)
    .sort((a, b) => b.prosperity - a.prosperity)
    .slice(0, limit)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}

function buildFloorLeaderboard(users, limit = 50) {
  const { displayLordName } = require('./lord-name');
  return Object.values(users)
    .filter((u) => (u.heroes || []).length > 0 && !isTestAccount(u.id))
    .map((u) => {
      const towerFloor = u.towerFloor || 0;
      const pveTier = u.pveTier || 0;
      const mapStages = mapStagesCleared(u.mapProgress);
      return {
        id: u.id,
        firstName: displayLordName(u),
        lordAvatarTemplateId: effectiveLordAvatarId(u),
        towerFloor,
        pveTier,
        mapStages,
        score: floorSortScore(u),
      };
    })
    .sort((a, b) => b.score - a.score || b.towerFloor - a.towerFloor)
    .slice(0, limit)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}

function buildWinsLeaderboard(users, limit = 50) {
  const { displayLordName } = require('./lord-name');
  return Object.values(users)
    .filter((u) => (u.heroes || []).length > 0 && !isTestAccount(u.id))
    .sort((a, b) => (b.wins || 0) - (a.wins || 0) || (b.pveTier || 0) - (a.pveTier || 0))
    .slice(0, limit)
    .map((u, i) => ({
      id: u.id,
      firstName: displayLordName(u),
      lordAvatarTemplateId: effectiveLordAvatarId(u),
      wins: u.wins || 0,
      gender: u.gender || 'male',
      rank: i + 1,
    }));
}

function buildAphroditesLeaderboard(users, limit = 50) {
  const { displayLordName } = require('./lord-name');
  return Object.values(users)
    .filter((u) => (u.heroes || []).length > 0 && !isTestAccount(u.id) && u.gender === 'female')
    .sort((a, b) => (b.wins || 0) - (a.wins || 0) || (b.pveTier || 0) - (a.pveTier || 0))
    .slice(0, limit)
    .map((u, i) => ({
      id: u.id,
      firstName: displayLordName(u),
      lordAvatarTemplateId: effectiveLordAvatarId(u),
      wins: u.wins || 0,
      gender: u.gender || 'male',
      rank: i + 1,
    }));
}

function buildGuildLeaderboard(guilds, users, heroPowerFn, limit = 30) {
  return Object.values(guilds || {})
    .map((g) => {
      const memberUsers = (g.members || []).map((id) => users[id]).filter(Boolean);
      const totalPower = memberUsers.reduce((sum, u) => sum + heroPowerFn(u), 0);
      const totalDamage = Object.values(g.boss?.damageLog || {}).reduce((s, v) => s + (v || 0), 0);
      return {
        id: g.id,
        name: g.name,
        icon: g.icon || '🛡️',
        memberCount: g.members?.length || 0,
        maxMembers: g.maxMembers || 20,
        totalPower,
        avgPower: memberUsers.length ? Math.round(totalPower / memberUsers.length) : 0,
        bossLevel: g.boss?.level || 1,
        bossDefeated: g.boss?.defeatedCount || 0,
        raidDamage: totalDamage,
      };
    })
    .filter((g) => g.memberCount > 0)
    .sort((a, b) => b.totalPower - a.totalPower || b.bossDefeated - a.bossDefeated || b.memberCount - a.memberCount)
    .slice(0, limit)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}

module.exports = {
  DEFAULT_LORD_AVATAR,
  effectiveLordAvatarId,
  buildPowerLeaderboard,
  buildProsperityLeaderboard,
  buildFloorLeaderboard,
  buildWinsLeaderboard,
  buildAphroditesLeaderboard,
  buildGuildLeaderboard,
  mapStagesCleared,
};
