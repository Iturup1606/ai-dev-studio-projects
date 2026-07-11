#!/usr/bin/env node
/**
 * Extract BattleTab, HeroesTab, ProfileTab, CastleTab bundles from App.jsx.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '../src');
const APP = path.join(SRC, 'App.jsx');

const lines = fs.readFileSync(APP, 'utf8').split('\n');

function sl(a, b) {
  return lines.slice(a - 1, b).join('\n');
}

const SHARED_IMPORTS = `import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { sceneBackgroundStyle } from '../constants/sceneBackgrounds';
import { assetUrl, uiAsset, buildingAsset, materialAsset, amuletAsset } from '../utils/imageAssets';
import { TAB_ICONS } from '../constants/tabIcons';
import NavIcon from '../components/NavIcon';
import SkillIcon from '../components/SkillIcon';
import EquipSprite from '../components/EquipSprite';
import GameButton from '../components/GameButton';
import LazyImg from '../components/LazyImg';
import StarRow from '../components/StarRow';
import { HelpButton, InfoTip, useInfo } from '../components/InfoTooltip';
import BattleTeamPowerPanel from '../components/BattleTeamPowerPanel';
import PvpSeasonPanel from '../components/PvpSeasonPanel';
import DisabledCtaHint, {
  pveFightDisabledReason,
  wavesDisabledReason,
  pvpFightDisabledReason,
  towerFightDisabledReason,
} from '../components/DisabledCtaHint';
import { resolveBackpackItemDisplay, legacyBackpackFromItems, CHEST_META, equipImageSrc } from '../utils/backpackItems';
import {
  HEROES_CATALOG, HERO_LOCAL, heroThumbSrc, heroCodexPortraitSrc, heroCardThumbSrc, heroArenaStanceSrc,
  heroCodexPortraitStyle, heroCodexFrameClass, catalogCodexFrameClass, normalizeHeroRarity, rarityFrameClass,
  resolveLordAvatar, resolveLordAvatarTemplateId,
} from '../data/heroesCatalog';
import {
  formatHeroHp, heroMaxHpDisplay, resolveCombatProfile, formatCombatStat, COMBAT_STAT_ORDER, COMBAT_STAT_META,
} from '../utils/heroDisplay';
import { skillStatChips, formatSkillStatsLine } from '../utils/skillStats';
import {
  EXPERTISE_MAX_PER_STAT, EXPERTISE_BONUS_PCT, EXPERTISE_STAT_ORDER, expertiseCostFor,
  expertiseStatMeta, formatExpertiseCost, expertiseResetCrystalCost,
} from '../utils/expertiseConfig';
import { getTelegramProfile, openTelegramGroupInviteLink, TELEGRAM_FRIENDS_INVITE_LINK } from '../platform';
import WalletConnectChip from '../components/WalletConnectChip';
import {
  fmt, fmtIncPerSec, buildResourceRows, castleUpgradeCostDisplay, buildingUpgradeCostDisplay,
  bossImageForFloor, floorPreviewImage, isLockedFloor, heroMatchesCodexFilter,
  WORLDS, PATH_POSITIONS, TOWER_VISIBLE_RANGE, PVE_FLOOR_VISIBLE, BOSS_FLOOR_IMAGES,
  CASTLE_BUILDINGS, MAP_W, MAP_H, CASTLE_ROOMS, SUMMON_COST, SUMMON_PITY_MAX, ALTAR_PORTRAIT,
  STAT_MAX, STAT_COLOR, HERO_CODEX_FILTERS, RARITY_STYLES, RARITY_LABEL,
  CDX_STAT_MAX, CDX_STAT_CLR, CDX_STAT_ICON, CDX_STAT_NAME,
  CASTLE_UPGRADES, DISPLAY_SLOTS, TREE_POSITIONS, layeredSceneBgStyle,
} from '../app/gameUiShared';

const BattleScene = lazy(() => import('../components/BattleScene'));
`;

function toExports(code, defaultName) {
  let out = code;
  if (defaultName) {
    out = out.replace(new RegExp(`function ${defaultName}\\(`), `export default function ${defaultName}(`);
  }
  const names = [...out.matchAll(/^function (\w+)\(/gm)].map((m) => m[1]);
  for (const name of names) {
    if (name === defaultName) continue;
    out = out.replace(new RegExp(`^function ${name}\\(`, 'm'), `export function ${name}(`);
  }
  return out;
}

const REMOVE_RANGES = [
  [1733, 2684],
  [2686, 3664],
  [3666, 4465],
  [4469, 4954],
];

fs.writeFileSync(path.join(SRC, 'tabs/BattleTab.jsx'), `${SHARED_IMPORTS}\n${toExports(sl(2686, 3664), 'BattleTab')}\n`);
fs.writeFileSync(path.join(SRC, 'tabs/CastleTab.jsx'), `${SHARED_IMPORTS}\n${toExports(sl(1733, 2684), null)}\n`);
fs.writeFileSync(path.join(SRC, 'tabs/HeroesTab.jsx'), `${SHARED_IMPORTS}\n${toExports(sl(3666, 4465), 'HeroesTab')}\n`);
fs.writeFileSync(path.join(SRC, 'tabs/ProfileTab.jsx'), `${SHARED_IMPORTS}\n${toExports(sl(4469, 4954), 'ProfileTab')}\n`);

const removeSet = new Set();
for (const [a, b] of REMOVE_RANGES) {
  for (let i = a; i <= b; i += 1) removeSet.add(i);
}
const kept = lines.filter((_, idx) => !removeSet.has(idx + 1));

const importInsert = `const LazyBattleTab = lazy(() => import('./tabs/BattleTab'));
const LazyHeroesTab = lazy(() => import('./tabs/HeroesTab'));
const LazyProfileTab = lazy(() => import('./tabs/ProfileTab'));
import {
  CastleHubScreen, CastleHubTab, AltarPanel, CastleRoomShell,
  CastleUpgradesSection, CastleDisplaySection, InstituteSection,
  AmuletsSection, CastleTreasuryPanel, CastleMapBuilding, QueueTimer,
} from './tabs/CastleTab';
`;

const lazyEventsIdx = kept.findIndex((l) => l.includes('const LazyEventsTab'));
if (lazyEventsIdx >= 0) {
  kept.splice(lazyEventsIdx + 1, 0, importInsert);
}

fs.writeFileSync(APP, `${kept.join('\n')}\n`);
console.log('Extracted tabs; App.jsx now', kept.length, 'lines');
