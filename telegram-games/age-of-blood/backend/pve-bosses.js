/**
 * Super-boss builders for tower / monster floors — shared with balance sim.
 */

const { bossStanceImage } = require('./pve-monsters');

const SUPER_MONSTER_TEMPLATES = {
  10: {
    templateId: 'boss_swamp_hydra',
    name: 'Пожиратель Топей',
    element: 'neutral',
    role: 'tank',
    base: { str: 24, int: 9, sta: 32, agi: 8, acc: 11 },
    skills: [
      { slot: 1, icon: '🐊', name: 'Топейное Сокрушение', unlockLevel: 1 },
      { slot: 2, icon: '☠️', name: 'Ядовитая Миазма', unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Чешуя Болота', unlockLevel: 1 },
      { slot: 4, icon: '🌊', name: 'Прилив Тьмы', unlockLevel: 1 },
    ],
  },
  20: {
    templateId: 'boss_sand_colossus',
    name: 'Колосс Пустошей',
    element: 'fire',
    role: 'tank',
    base: { str: 26, int: 11, sta: 30, agi: 10, acc: 13 },
    skills: [
      { slot: 1, icon: '🦂', name: 'Удар Песков', unlockLevel: 1 },
      { slot: 2, icon: '🔥', name: 'Огненная Буря', unlockLevel: 1 },
      { slot: 3, icon: '🪨', name: 'Каменная Броня', unlockLevel: 1 },
      { slot: 4, icon: '🌪️', name: 'Песчаный Вихрь', unlockLevel: 1 },
    ],
  },
  30: {
    templateId: 'boss_frost_lich',
    name: 'Ледяной Лич',
    element: 'ice',
    role: 'mage',
    base: { str: 11, int: 30, sta: 18, agi: 14, acc: 20 },
    skills: [
      { slot: 1, icon: '❄️', name: 'Ледяной Шип', unlockLevel: 1 },
      { slot: 2, icon: '🌀', name: 'Метель', unlockLevel: 1 },
      { slot: 3, icon: '💀', name: 'Проклятие Холода', unlockLevel: 1 },
      { slot: 4, icon: '🧊', name: 'Вечная Зима', unlockLevel: 1 },
    ],
  },
};

function superMonsterTemplateForFloor(floor) {
  const key = floor <= 30 ? floor : (((Math.floor(floor / 10) - 1) % 3) + 1) * 10;
  return SUPER_MONSTER_TEMPLATES[key] || SUPER_MONSTER_TEMPLATES[10];
}

function buildSuperMonsterTeam(floor, teamAvgLevel = 5) {
  const def = superMonsterTemplateForFloor(floor);
  const bossTier = Math.floor(floor / 10);
  const scale = Math.pow(1.038, floor);
  const heroCurve = 1 + teamAvgLevel * 0.02;
  const lvl = Math.max(1, Math.floor(3 + floor * 0.6));
  const statMult = (1 + (lvl - 1) * 0.06) * (1 + floor * 0.03) * heroCurve * 1.28;
  const dmgMult = 1 + floor * 0.018;
  const stats = {
    str: Math.round(def.base.str * statMult * dmgMult),
    int: Math.round(def.base.int * statMult * dmgMult),
    sta: Math.round(def.base.sta * statMult * 1.1),
    agi: Math.round(def.base.agi * statMult),
    acc: Math.round(def.base.acc * statMult),
  };
  const maxHp = Math.round((stats.sta * 50 + 180 * bossTier) * scale);
  const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
  return [{
    templateId: def.templateId,
    name: def.name,
    element: def.element,
    level: lvl,
    stats,
    maxHp,
    role: def.role,
    isBoss: true,
    image: bossStanceImage(def.templateId),
    skills: def.skills.map(s => ({
      ...s,
      level: s.unlockLevel <= skillLvl ? skillLvl : 0,
    })),
  }];
}

module.exports = {
  SUPER_MONSTER_TEMPLATES,
  superMonsterTemplateForFloor,
  buildSuperMonsterTeam,
};
