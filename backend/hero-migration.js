/**
 * Hero catalog migration — maps legacy hero templateIds to the 2D catalog.
 * Single source of truth: shared/heroes-config.json
 *
 * IMPORTANT: migration must NEVER delete owned heroes — only remap legacy IDs
 * and sync names/skills from the current catalog.
 */

const HERO_MIGRATION_VERSION = 5;

// Стартеры нового ростера battle-arena (замена 04.09). DEFAULT_LORD_AVATAR —
// первый из них. Прежние стартеры мигрируют на них же через OLD_TO_NEW_FULL.
const { STARTER_HERO_IDS } = require('./hero-replacement-map');

const DEFAULT_LORD_AVATAR = STARTER_HERO_IDS[0];

const LEGACY_HERO_IDS = new Set([
  'bronislav', 'zhdan', 'istoma', 'ogneslav', 'mlada', 'zvenislava', 'vseslav', 'svetozar', 'yaroslav',
  'miroslava', 'bog_yarosti', 'gromovaya_pech', 'brynhilda', 'boginia_voiny', 'kuklovod', 'zhelezny_shon',
  'mudry_mag', 'devyatihvostaya', 'rytsar_zari', 'povelitel_haosa', 'vedma_char', 'svet_slavy',
  'koroleva_morgana', 'prizrachny_klinok', 'hranitel_bezdny', 'povelitel_drakonov', 'bozhestvenny_strazh',
  'pavshaya_princessa', 'krovavyy_berserk', 'korol_mertvyh', 'vladyka_shtormov', 'kuznechny_grom',
  'ledyanaya_strazha', 'sokoliny_glaz', 'burevoy_veter', 'tihaya_smert', 'strannik_pustoshei',
  'klinok_rassveta', 'ognenny_strazh', 'boginya_boya',
]);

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
  // Замена ростера battle-arena (04.09): живые id старого каталога → новые
  // герои 1:1. Проверяется ПЕРВОЙ — легаси-маппинг ниже отдаёт промежуточные
  // id старого каталога, которые тоже уходят через неё (bronislav →
  // bloodline_militia_spearman → ba_dawnguard).
  const { OLD_TO_NEW_FULL } = require('./hero-replacement-map');
  const swapped = OLD_TO_NEW_FULL[templateId];
  if (swapped && validIds.has(swapped)) return swapped;
  const mapped = OLD_TO_NEW[templateId];
  if (mapped) return resolveHeroTemplateId(mapped, validIds);
  return templateId;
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

function syncHeroFromTemplate(hero, template) {
  if (!hero || !template) return false;
  let changed = false;

  const existingBySlot = Object.fromEntries((hero.skills || []).map((s) => [s.slot, s]));
  const catalogSkills = (template.skills || []).map((s) => ({
    ...s,
    level: existingBySlot[s.slot]?.level ?? 0,
  }));
  if (JSON.stringify(hero.skills) !== JSON.stringify(catalogSkills)) {
    hero.skills = catalogSkills;
    changed = true;
  }

  if (template.name && hero.name !== template.name) {
    hero.name = template.name;
    changed = true;
  }
  if (template.maxStars && hero.maxStars !== template.maxStars) {
    hero.maxStars = template.maxStars;
    changed = true;
  }
  if (template.tier && hero.tier !== template.tier) {
    hero.tier = template.tier;
    changed = true;
  }
  if (template.rarity && hero.rarity !== template.rarity) {
    hero.rarity = template.rarity;
    changed = true;
  }
  if (template.element && hero.element !== template.element) {
    hero.element = template.element;
    changed = true;
  }
  if (template.base) {
    const nextBase = { ...template.base };
    if (JSON.stringify(hero.base) !== JSON.stringify(nextBase)) {
      hero.base = nextBase;
      changed = true;
    }
  }
  const portrait = template.portrait;
  if (portrait && hero.image !== portrait) {
    hero.image = portrait;
    changed = true;
  }
  return changed;
}

/** Snapshot roster before migration so we can recover from accidental loss. */
function snapshotHeroRoster(user) {
  if (!user || !Array.isArray(user.heroes) || !user.heroes.length) return;
  const count = user.heroes.length;
  if (count > (user._heroesPeakCount || 0)) user._heroesPeakCount = count;
  if (!user._heroesSnapshot || user._heroesSnapshot.length < count) {
    user._heroesSnapshot = JSON.parse(JSON.stringify(user.heroes));
    user._heroesSnapshotAt = Date.now();
  }
}

/**
 * Вызывать ТОЛЬКО после подтверждённого (легального) изменения размера ростера:
 * дедуп дубликатов в миграции, fusion-сжигание. Легальное сжатие обязано
 * сдвинуть и пик, и снимок — иначе recoverHeroRosterIfNeeded принимает его за
 * потерю и откатывает ростер на старый снимок (навыки = 0) при каждой загрузке.
 */
function refreshHeroRosterSnapshot(user) {
  if (!user) return;
  const heroes = Array.isArray(user.heroes) ? user.heroes : [];
  user._heroesPeakCount = heroes.length;
  user._heroesSnapshot = JSON.parse(JSON.stringify(heroes));
  user._heroesSnapshotAt = Date.now();
}

/**
 * If migration accidentally dropped heroes, restore the last snapshot and remap.
 * @returns {boolean} true if roster was recovered
 */
function recoverHeroRosterIfNeeded(user, ctx) {
  if (!user?._heroesSnapshot?.length) return false;
  const peak = user._heroesPeakCount || user._heroesSnapshot.length;
  const current = user.heroes?.length || 0;
  if (peak < 4 || current >= peak * 0.75) return false;

  console.warn(
    `♻️  Игрок ${user.id}: восстановление героев из снимка (${current} → ${user._heroesSnapshot.length})`,
  );
  // MERGE, а не полная замена: текущий ростер мог быть свежее снимка (игрок
  // качал навыки/уровни ПОСЛЕ снимка), и замена затирала эту прокачку нулями
  // из старого снимка. Живых героев не трогаем, из снимка добираем только
  // пропавших.
  const currentHeroes = Array.isArray(user.heroes) ? user.heroes : [];
  const heroKey = (h) => h?.uid || `${h?.templateId || ''}:${h?.name || ''}`;
  const currentKeys = new Set(currentHeroes.map(heroKey).filter(Boolean));
  const missing = user._heroesSnapshot.filter((h) => {
    const key = heroKey(h);
    return key && !currentKeys.has(key);
  });
  user.heroes = [
    ...currentHeroes,
    ...JSON.parse(JSON.stringify(missing)),
  ];
  remapHeroRoster(user, ctx);
  user._heroesSnapshot = JSON.parse(JSON.stringify(user.heroes));
  user._heroesSnapshotAt = Date.now();
  return true;
}

function remapHeroRoster(user, ctx) {
  const { validIds, heroNameById, portraitById, templatesById } = ctx;
  if (!Array.isArray(user.heroes)) user.heroes = [];

  for (const hero of user.heroes) {
    const newId = resolveHeroTemplateId(hero.templateId, validIds);
    if (newId !== hero.templateId) hero.templateId = newId;
    if (heroNameById[hero.templateId]) hero.name = heroNameById[hero.templateId];
    const portrait = portraitById[hero.templateId];
    if (portrait) hero.image = portrait;
    const template = templatesById?.[hero.templateId];
    if (template) syncHeroFromTemplate(hero, template);
  }
}

/** Debug/admin only — removes heroes outside the catalog. */
function purgeInvalidHeroes(user, validIds) {
  if (!Array.isArray(user.heroes)) {
    user.heroes = [];
    return 0;
  }
  const before = user.heroes.length;
  user.heroes = user.heroes.filter((h) => {
    if (!h?.templateId) return false;
    if (LEGACY_HERO_IDS.has(h.templateId)) return false;
    return validIds.has(h.templateId);
  });
  return before - user.heroes.length;
}

function migrateV2(user, ctx) {
  const { validIds, heroNameById, portraitById } = ctx;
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
    let itemsChanged = false;
    for (const [key, count] of Object.entries(user.backpackItems)) {
      if (!key.startsWith('card:')) continue;
      const tid = key.slice(5);
      const newId = resolveHeroTemplateId(tid, validIds);
      if (newId === tid) continue;
      const n = Number(count) || 0;
      delete nextItems[key];
      const newKey = `card:${newId}`;
      nextItems[newKey] = (nextItems[newKey] || 0) + n;
      itemsChanged = true;
    }
    if (itemsChanged) {
      user.backpackItems = nextItems;
      changed = true;
    }
  }

  const lordId = resolveHeroTemplateId(user.lordAvatarTemplateId, validIds);
  const nextLord = validIds.has(lordId) ? lordId : DEFAULT_LORD_AVATAR;
  if (user.lordAvatarTemplateId !== nextLord) {
    user.lordAvatarTemplateId = nextLord;
    changed = true;
  }

  // Отложенные награды с картой героя (ранги, админка): id ремапим, иначе при
  // замене ростера игрок заберёт карту НЕСУЩЕСТВУЮЩЕГО героя.
  if (Array.isArray(user.pendingRewards)) {
    for (const entry of user.pendingRewards) {
      if (entry?.type === 'heroCard' && entry.id) {
        const newId = resolveHeroTemplateId(entry.id, validIds);
        if (newId !== entry.id) { entry.id = newId; changed = true; }
      }
    }
  }

  return changed;
}

function migrateV3(user, ctx) {
  let changed = false;
  for (const hero of user.heroes || []) {
    const template = ctx.templatesById?.[hero.templateId];
    if (syncHeroFromTemplate(hero, template)) changed = true;
  }
  return changed;
}

function migrateV4(user, ctx) {
  snapshotHeroRoster(user);
  const before = user.heroes?.length || 0;
  remapHeroRoster(user, ctx);
  const recovered = recoverHeroRosterIfNeeded(user, ctx);
  const after = user.heroes?.length || 0;
  return recovered || before !== after;
}

/**
 * @param {object} user
 * @param {{ validIds: Set<string>, heroNameById: Record<string,string>, portraitById: Record<string,string>, templatesById?: Record<string,object> }} ctx
 */
function migrateUserHeroData(user, ctx) {
  if (!user) return false;
  const version = user.heroMigrationVersion || 0;
  if (version >= HERO_MIGRATION_VERSION) return false;

  let changed = false;

  if (version < 2) {
    if (migrateV2(user, ctx)) changed = true;
    user.heroMigrationVersion = 2;
  }

  if (user.heroMigrationVersion < 3) {
    if (migrateV3(user, ctx)) changed = true;
    user.heroMigrationVersion = 3;
  }

  if (user.heroMigrationVersion < 4) {
    if (migrateV4(user, ctx)) changed = true;
    user.heroMigrationVersion = 4;
  }

  if (user.heroMigrationVersion < 5) {
    // V5 — ЗАМЕНА РОСТЕРА battle-arena (04.09): снимок ростера «до» и ремап
    // старых id в новых героев через OLD_TO_NEW_FULL. Та же безопасная
    // механика, что V4 (snapshot → remap → recovery): прогресс по uid цел.
    // Сам ремап идёт и в reconcileHeroRoster на каждой загрузке — версия
    // фиксирует одноразовое применение для учёта/тестов.
    if (migrateV4(user, ctx)) changed = true;
    user.heroMigrationVersion = 5;
  }

  return changed;
}

/** Sync catalog fields on every profile load (safe, no deletions). */
function reconcileHeroRoster(user, ctx) {
  if (!user) return false;
  snapshotHeroRoster(user);
  const before = user.heroes?.length || 0;
  remapHeroRoster(user, ctx);
  recoverHeroRosterIfNeeded(user, ctx);
  const after = user.heroes?.length || 0;
  if (after > (user._heroesPeakCount || 0)) user._heroesPeakCount = after;
  return before !== after;
}

module.exports = {
  HERO_MIGRATION_VERSION,
  STARTER_HERO_IDS,
  DEFAULT_LORD_AVATAR,
  OLD_TO_NEW,
  LEGACY_HERO_IDS,
  resolveHeroTemplateId,
  syncHeroFromTemplate,
  snapshotHeroRoster,
  refreshHeroRosterSnapshot,
  recoverHeroRosterIfNeeded,
  remapHeroRoster,
  purgeInvalidHeroes,
  reconcileHeroRoster,
  migrateUserHeroData,
};
