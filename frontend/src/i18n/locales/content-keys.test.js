/**
 * i18n-контракт (1.8.2), фронт-часть: каждый *Key, который backend-конфиги
 * отдают вместе с русским фолбэком (name/desc/label), должен существовать
 * во всех трёх словарях (ru/en/zh), а в en и zh — без кириллицы.
 *
 * Парный backend-тест (наличие самих *Key в записях):
 * backend/tests/i18n-content-keys.test.js.
 */
import { describe, it, expect } from 'vitest';
import ru from './ru';
import en from './en';
import zh from './zh';

import craft from '../../../../backend/craft-config.js';
import equip from '../../../../backend/equipment-data.js';
import allianceCfg from '../../../../backend/alliance-config.js';
import pveBosses from '../../../../backend/pve-bosses.js';
import pveMonsters from '../../../../backend/pve-monsters.js';
import buildingsProgression from '../../../../backend/buildings-progression.js';
import dailyQuests from '../../../../backend/daily-quests.js';
import betaRewards from '../../../../backend/beta-rewards.js';
import territory from '../../../../backend/territory.js';

const CYRILLIC = /[А-Яа-яЁё]/;

function getNested(obj, path) {
  return path.split('.').reduce((acc, part) => (acc && acc[part] != null ? acc[part] : undefined), obj);
}

/** Все строковые значения полей, оканчивающихся на Key (nameKey, descKey, …). */
function collectKeys(value, out = new Set()) {
  if (!value || typeof value !== 'object') return out;
  if (Array.isArray(value)) {
    value.forEach((v) => collectKeys(v, out));
    return out;
  }
  for (const [k, v] of Object.entries(value)) {
    if (k.endsWith('Key') && typeof v === 'string') out.add(v);
    else collectKeys(v, out);
  }
  return out;
}

function gatherContentKeys() {
  const keys = new Set();
  collectKeys(craft.publicCraftConfig(), keys);
  collectKeys(equip.CRAFT_RECIPES, keys);
  collectKeys(allianceCfg.BUILDINGS, keys);
  collectKeys(allianceCfg.TECH_TREE, keys);
  collectKeys(allianceCfg.FORTRESS_TEMPLATES, keys);
  collectKeys(pveBosses.SUPER_MONSTER_TEMPLATES, keys);
  collectKeys(pveBosses.WEEKLY_BOSS_MODIFIERS, keys);
  collectKeys(pveMonsters.MONSTER_DEFS, keys);
  collectKeys(pveMonsters.DEFAULT_MONSTER_SKILLS, keys);
  collectKeys(buildingsProgression.BUILDINGS, keys);
  collectKeys(betaRewards.RANK_REWARD_TIERS, keys);
  for (const q of dailyQuests.DAILY_QUEST_DEFS) keys.add(`quests.${q.metric}`);
  // Стражи территорий: nameKey territory.guard.<idx> (routes/territory.js).
  territory.TERRITORY_GUARD_NAMES.forEach((_, idx) => keys.add(`territory.guard.${idx}`));
  // Рейд-босс альянса и его скилы (alliance.js / routes/guild.js).
  keys.add('alliance.bossNames.varkhan');
  for (const id of ['cleave', 'chains', 'rage', 'heart']) {
    keys.add(`alliance.bossSkills.${id}`);
    keys.add(`alliance.bossSkillDesc.${id}`);
  }
  keys.add('alliance.bossRewardChest');
  // Роли альянса (alliance.js roleKey).
  for (const role of ['magister', 'officer', 'veteran', 'recruit']) keys.add(`alliance.roles.${role}`);
  // Сентинел доп. удара в логе боя (combat-engine «Доп. удар»).
  keys.add('battleLog.extraHit');
  // Классические сундуки (server.js CHEST_TYPES).
  for (const id of ['wood', 'iron', 'gold']) keys.add(`chest.name.${id}`);
  return [...keys];
}

const CONTENT_KEYS = gatherContentKeys();

describe('i18n-контракт: все backend *Key покрыты словарями ru/en/zh', () => {
  it('собрано ощутимое число ключей (защита от пустой выборки)', () => {
    // Монстры + скилы + крафт + альянс + прочее — сотни ключей.
    expect(CONTENT_KEYS.length).toBeGreaterThan(250);
  });

  for (const [name, messages] of [['ru', ru], ['en', en], ['zh', zh]]) {
    it(`${name}: каждый ключ существует и не пуст`, () => {
      const missing = CONTENT_KEYS.filter((key) => {
        const value = getNested(messages, key);
        return typeof value !== 'string' || value.length === 0;
      });
      expect(missing, `нет ключей: ${missing.slice(0, 20).join(', ')}`).toEqual([]);
    });
  }

  for (const [name, messages] of [['en', en], ['zh', zh]]) {
    it(`${name}: ни одно значение не содержит кириллицы`, () => {
      const cyrillic = CONTENT_KEYS.filter((key) => CYRILLIC.test(getNested(messages, key) || ''));
      expect(cyrillic, `кириллица в: ${cyrillic.slice(0, 20).join(', ')}`).toEqual([]);
    });
  }

  it('ru: имена монстров действительно русские (не сырой en-фолбэк)', () => {
    expect(getNested(ru, 'monster.name.goblin')).toBe('Гоблин');
    expect(getNested(ru, 'monster.name.boss_gravemaw_colossus')).toBe('Колосс Могильной Пасти');
  });

  it('en: имена боссов переведены', () => {
    expect(getNested(en, 'monster.name.boss_gravemaw_colossus')).toBe('Gravemaw Colossus');
    expect(getNested(en, 'alliance.techNames.war_drill')).toBe('War Drill');
  });
});
