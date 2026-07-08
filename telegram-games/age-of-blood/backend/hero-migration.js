/**
 * Hero catalog v2 migration — maps legacy hero templateIds to the 2D catalog.
 * Single source of truth: shared/heroes-config.json
 */

const HERO_MIGRATION_VERSION = 2;

const STARTER_HERO_IDS = [
  'bloodline_militia_spearman',
  'ash_village_archer',
  'candle_acolyte',
];

const DEFAULT_LORD_AVATAR = STARTER_HERO_IDS[0];

/** @type {Record<string, string>} */
const OLD_TO_NEW = {
  bronislav: 'bloodline_militia_spearman',
  zhdan: 'ash_village_archer',
  istoma: 'candle_acolyte',
  ogneslav: 'red_anvil_veteran',
  mlada: 'grave_mist_adept',
  zvenislava: 'blackwood_crossbowman',
  vseslav: 'rust_guard_recruit',
  svetozar: 'grave_mist_adept',
  yaroslav: 'red_anvil_veteran',
  miroslava: 'iron_chapel_guard',
  bog_yarosti: 'iron_chapel_guard',
  gromovaya_pech: 'grave_mist_adept',
  brynhilda: 'red_anvil_veteran',
  boginia_voiny: 'grave_mist_adept',
  kuklovod: 'grave_mist_adept',
  zhelezny_shon: 'iron_chapel_guard',
  mudry_mag: 'grave_mist_adept',
  devyatihvostaya: 'grave_mist_adept',
  rytsar_zari: 'iron_chapel_guard',
  povelitel_haosa: 'grave_mist_adept',
  vedma_char: 'grave_mist_adept',
  svet_slavy: 'iron_chapel_guard',
  koroleva_morgana: 'grave_mist_adept',
  prizrachny_klinok: 'alley_bloodknife',
  hranitel_bezdny: 'iron_chapel_guard',
  povelitel_drakonov: 'red_anvil_veteran',
  bozhestvenny_strazh: 'iron_chapel_guard',
  pavshaya_princessa: 'grave_mist_adept',
  krovavyy_berserk: 'graveyard_brawler',
  korol_mertvyh: 'grave_mist_adept',
  vladyka_shtormov: 'red_anvil_veteran',
  kuznechny_grom: 'iron_chapel_guard',
  ledyanaya_strazha: 'grave_mist_adept',
  sokoliny_glaz: 'blackwood_crossbowman',
  burevoy_veter: 'red_anvil_veteran',
  tihaya_smert: 'alley_bloodknife',
  strannik_pustoshei: 'rust_guard_recruit',
  klinok_rassveta: 'graveyard_brawler',
  ognenny_strazh: 'iron_chapel_guard',
  boginya_boya: 'graveyard_brawler',
};

function resolveHeroTemplateId(templateId, validIds) {
  if (!templateId) return DEFAULT_LORD_AVATAR;
  if (validIds.has(templateId)) return templateId;
  const mapped = OLD_TO_NEW[templateId];
  if (mapped && validIds.has(mapped)) return mapped;
  return DEFAULT_LORD_AVATAR;
}

function remapCountMap(map, validIds) {
  if (!map || typeof map !== 'object') return { next: {}, changed: false };
  const next = {};
  let changed = false;
  for (const [tid, count] of Object.entries(map)) {
    const n = Number(count) || 0;
    if (n <= 0) continue;
    const newId = resolveHeroTemplateId(tid, validIds);
    if (newId !== tid) changed = true;
    next[newId] = (next[newId] || 0) + n;
  }
  return { next, changed };
}

/**
 * @param {object} user
 * @param {{ validIds: Set<string>, heroNameById: Record<string,string>, portraitById: Record<string,string> }} ctx
 */
function migrateUserHeroData(user, ctx) {
  if (!user) return false;
  const { validIds, heroNameById, portraitById } = ctx;
  if (user.heroMigrationVersion >= HERO_MIGRATION_VERSION) return false;

  let changed = false;

  if (!Array.isArray(user.heroes)) user.heroes = [];

  for (const hero of user.heroes) {
    const newId = resolveHeroTemplateId(hero.templateId, validIds);
    if (newId !== hero.templateId) {
      hero.templateId = newId;
      changed = true;
    }
    if (heroNameById[hero.templateId] && hero.name !== heroNameById[hero.templateId]) {
      hero.name = heroNameById[hero.templateId];
      changed = true;
    }
    const portrait = portraitById[hero.templateId];
    if (portrait && hero.image !== portrait) {
      hero.image = portrait;
      changed = true;
    }
  }

  const shardRemap = remapCountMap(user.heroShards, validIds);
  if (shardRemap.changed) {
    user.heroShards = shardRemap.next;
    changed = true;
  }

  const legacyBackpack = remapCountMap(user.backpack, validIds);
  if (legacyBackpack.changed) {
    user.backpack = legacyBackpack.next;
    changed = true;
  }

  if (user.backpackItems && typeof user.backpackItems === 'object') {
    const nextItems = { ...user.backpackItems };
    for (const [key, count] of Object.entries(user.backpackItems)) {
      if (!key.startsWith('card:')) continue;
      const tid = key.slice(5);
      const newId = resolveHeroTemplateId(tid, validIds);
      if (newId === tid) continue;
      const n = Number(count) || 0;
      delete nextItems[key];
      const newKey = `card:${newId}`;
      nextItems[newKey] = (nextItems[newKey] || 0) + n;
      changed = true;
    }
    if (changed) user.backpackItems = nextItems;
  }

  const lordId = resolveHeroTemplateId(user.lordAvatarTemplateId, validIds);
  if (user.lordAvatarTemplateId !== lordId) {
    user.lordAvatarTemplateId = lordId;
    changed = true;
  }

  user.heroMigrationVersion = HERO_MIGRATION_VERSION;
  return changed;
}

module.exports = {
  HERO_MIGRATION_VERSION,
  STARTER_HERO_IDS,
  DEFAULT_LORD_AVATAR,
  OLD_TO_NEW,
  resolveHeroTemplateId,
  migrateUserHeroData,
};
