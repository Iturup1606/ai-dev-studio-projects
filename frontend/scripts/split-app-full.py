#!/usr/bin/env python3
"""Split App.jsx.bak into modular structure."""
import os
import re

BASE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'src'))
BAK = os.path.join(BASE, 'App.jsx.bak')

with open(BAK, 'r', encoding='utf-8') as f:
    L = f.readlines()

def sl(a, b):
    return ''.join(L[a-1:b])

def wr(rel, content):
    p = os.path.join(BASE, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w', encoding='utf-8') as f:
        f.write(content.rstrip() + '\n')
    n = content.count('\n') + 1
    print(f'{rel}: {n} lines')

def exp_funcs(s):
    return re.sub(r'^function (\w+)', r'export function \1', s, flags=re.M)

def exp_consts(s):
    return re.sub(r'^const (\w+)', r'export const \1', s, flags=re.M)

# ─── heroesCatalog.js ───
hc = sl(21, 822) + sl(1230, 1263) + sl(3077, 3085)
hc = hc.replace("import.meta.glob('./assets/", "import.meta.glob('../assets/")
hc = hc.replace('const HEROES_CATALOG', 'export const HEROES_CATALOG')
hc = hc.replace('const BATTLE_PORTRAITS', 'export const BATTLE_PORTRAITS')
hc = hc.replace('const BATTLE_STANCES', 'export const BATTLE_STANCES')
hc = hc.replace('const HERO_LOCAL', 'export const HERO_LOCAL')
hc = hc.replace('const CLASS_SYNERGY', 'export const CLASS_SYNERGY')
hc = exp_funcs(hc)
hc = hc.replace("  return LORD_EMBLEM;", "  return '/images/ui/hub/hub-castle.png';")
wr('data/heroesCatalog.js', hc)

# ─── constants.js ───
cn = (
    sl(825, 825) + sl(1021, 1072) + sl(1077, 1083) + sl(1118, 1122) +
    sl(1307, 1340) + sl(1510, 1532) + sl(2105, 2123) + sl(2293, 2300) +
    sl(2336, 2435) + sl(2492, 2546) + sl(3045, 3051) + sl(3283, 3289) +
    sl(3473, 3474) + sl(3702, 3716) + sl(4263, 4268) + sl(4629, 4678) +
    sl(4772, 4773) + sl(4991, 5000) + sl(5356, 5356) + sl(5657, 5664) +
    sl(5727, 5750) + sl(5962, 5971) + sl(6037, 6037)
)
cn = exp_consts(cn)
wr('app/constants.js', cn)

# ─── gameUtils.js ───
gu = (
    sl(827, 882) + sl(1087, 1093) + sl(1342, 1369) +
    sl(1533, 1567) + sl(4270, 4282) + sl(4650, 4665) +
    sl(5609, 5615) + sl(6039, 6044)
)
gu = 'import EQUIPMENT_CATALOG_LOCAL from \'../data/equipment.json\';\n\n' + gu
gu = exp_consts(gu)
gu = exp_funcs(gu)
wr('app/gameUtils.js', gu)

# ─── shared components ───
SHARED_IMPORTS = """import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import NavIcon from '../components/NavIcon';
import SkillIcon from '../components/SkillIcon';
import { HelpButton, InfoTip, useInfo } from '../components/InfoTooltip';
import { HERO_LOCAL } from '../data/heroesCatalog';
import { fmt, fmtIncPerSec, buildResourceRows } from '../app/gameUtils';
import { LORD_EMBLEM, NAV_TABS, RES_META } from '../app/constants';

"""

wr('components/shared/StarRow.jsx', SHARED_IMPORTS + exp_funcs(sl(884, 904)))
wr('components/shared/HeroCard.jsx', SHARED_IMPORTS + "import { StarRow } from './StarRow';\n\n" + exp_funcs(sl(906, 971)))
wr('components/shared/ModalSheet.jsx', SHARED_IMPORTS + exp_funcs(sl(973, 987)))
wr('components/shared/Embers.jsx', SHARED_IMPORTS + exp_funcs(sl(990, 1018)))
wr('components/shared/SoonModal.jsx', SHARED_IMPORTS + exp_funcs(sl(1265, 1276)))
wr('components/shared/MailModal.jsx', SHARED_IMPORTS + exp_funcs(sl(1278, 1305)))
wr('components/shared/ResourceBar.jsx', SHARED_IMPORTS + exp_funcs(sl(1371, 1406)))
wr('components/shared/LordStrip.jsx', SHARED_IMPORTS + exp_funcs(sl(1408, 1435)))
wr('components/shared/TabTransition.jsx', SHARED_IMPORTS + exp_funcs(sl(1437, 1443)))
wr('components/shared/ResourceFloatLayer.jsx', SHARED_IMPORTS + exp_funcs(sl(1445, 1460)))
wr('components/shared/TopPanel.jsx', SHARED_IMPORTS + """import { ResourceBar } from './ResourceBar';
import { LordStrip } from './LordStrip';

""" + exp_funcs(sl(1462, 1505)))
wr('components/shared/TabBackBar.jsx', SHARED_IMPORTS + exp_funcs(sl(2301, 2310)))
wr('components/shared/BottomNav.jsx', SHARED_IMPORTS + exp_funcs(sl(2312, 2331)))
wr('components/shared/TabTitleRow.jsx', SHARED_IMPORTS + exp_funcs(sl(3058, 3075)))

shared_index = """export { StarRow } from './StarRow';
export { HeroCard } from './HeroCard';
export { ModalSheet } from './ModalSheet';
export { Embers } from './Embers';
export { SoonModal } from './SoonModal';
export { MailModal } from './MailModal';
export { ResourceBar } from './ResourceBar';
export { LordStrip } from './LordStrip';
export { TabTransition } from './TabTransition';
export { ResourceFloatLayer } from './ResourceFloatLayer';
export { TopPanel } from './TopPanel';
export { TabBackBar } from './TabBackBar';
export { BottomNav } from './BottomNav';
export { TabTitleRow } from './TabTitleRow';
"""
wr('components/shared/index.js', shared_index)

# ─── modals ───
MODAL_IMPORTS = """import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { InfoTip } from '../components/InfoTooltip';
import { StarRow } from '../components/shared/StarRow';
import { ModalSheet } from '../components/shared/ModalSheet';
import { HERO_LOCAL, HEROES_CATALOG } from '../data/heroesCatalog';
import { rarityOf } from '../app/gameUtils';
import { DAILY_REWARDS_UI, TUTORIAL_STEPS } from '../app/constants';
import { fmt } from '../app/gameUtils';
import { CHEST_META } from '../utils/backpackItems';
import NavIcon from '../components/NavIcon';

"""

wr('modals/ChestRewardModal.jsx', MODAL_IMPORTS + exp_funcs(sl(3717, 3742)))
wr('modals/BackpackModal.jsx', MODAL_IMPORTS + exp_funcs(sl(3829, 3871)))
wr('modals/TutorialOverlay.jsx', MODAL_IMPORTS + exp_funcs(sl(5665, 5723)))
wr('modals/WelcomeTicketsModal.jsx', MODAL_IMPORTS + exp_funcs(sl(5751, 5803)))
wr('modals/IntroScreen.jsx', MODAL_IMPORTS + exp_funcs(sl(5805, 5957)))
wr('modals/DailyLoginModal.jsx', MODAL_IMPORTS + exp_funcs(sl(5972, 6009)))
wr('modals/OfflineIncomeModal.jsx', MODAL_IMPORTS + exp_funcs(sl(6014, 6035)))

modals_index = """export { TutorialOverlay } from './TutorialOverlay';
export { DailyLoginModal } from './DailyLoginModal';
export { OfflineIncomeModal } from './OfflineIncomeModal';
export { WelcomeTicketsModal } from './WelcomeTicketsModal';
export { IntroScreen } from './IntroScreen';
export { MailModal } from '../components/shared/MailModal';
export { ChestRewardModal } from './ChestRewardModal';
export { BackpackModal } from './BackpackModal';
"""
wr('modals/index.jsx', modals_index)

# ─── castle tab ───
CASTLE_IMPORTS = """import React, { useState, useEffect, useCallback, useMemo } from 'react';
import NavIcon from '../components/NavIcon';
import HomeHubAtmosphere from '../components/HomeHubAtmosphere';
import WalletConnectChip from '../components/WalletConnectChip';
import ProgressGoalsPanel from '../components/ProgressGoalsPanel';
import { HelpButton, InfoTip } from '../components/InfoTooltip';
import { LordStrip, ResourceBar, TabTitleRow } from '../components/shared';
import { SummonReveal } from './summon';
import {
  HERO_LOCAL, HEROES_CATALOG, heroThumbSrc, heroCodexPortraitSrc,
  heroCodexFrameClass, catalogCodexFrameClass,
} from '../data/heroesCatalog';
import {
  TAB_ICONS, CASTLE_ROOMS, HOME_LEFT_NAV, HOME_FLOAT_ACTIONS,
  HERO_STATUS_IN_SQUAD, HERO_STATUS_CASTLE, CASTLE_BUILDINGS, TREE_POSITIONS,
  MAP_W, MAP_H, CASTLE_UPGRADES, DISPLAY_SLOTS, CASTLE_INFO,
  RES_ICON_PATHS, SUMMON_COST, SUMMON_PITY_MAX, ALTAR_PORTRAIT,
  RARITY_STYLES, CATALOG_RARITY_TO_KEY, REWARDS_BACKGROUNDS,
} from '../app/constants';
import {
  fmt, buildingUpgradeCostDisplay, castleUpgradeCostDisplay,
  requiredCastleLevelForBuilding, requiredCastleLevelForDisplaySlot,
  insufficientResourcesMessage, findMissingSpendableResource, rarityOf,
} from '../app/gameUtils';
import { StarRow, HeroCard } from '../components/shared';
import { api } from '../utils/api.js';

"""

# summon sub-module
SUMMON_IMPORTS = """import React, { useState, useEffect } from 'react';
import { HERO_LOCAL } from '../data/heroesCatalog';
import { HEROES_CATALOG } from '../data/heroesCatalog';
import { RARITY_STYLES, CATALOG_RARITY_TO_KEY, REWARDS_BACKGROUNDS } from '../app/constants';
import { rarityOf } from '../app/gameUtils';
import { StarRow } from '../components/shared';

"""
summon_body = exp_funcs(sl(1095, 1225))
wr('tabs/castle/summon.jsx', SUMMON_IMPORTS + summon_body)

castle_body = (
    sl(2125, 2288) + sl(2437, 3038) + sl(3330, 3469)
)
castle_body = castle_body.replace('function HubSquadCard', 'export function HubSquadCard')
castle_body = re.sub(r'^function (Castle|Altar|Queue|CastleUpgrades|CastleDisplay|Amulets|Institute)', r'export function \1', castle_body, flags=re.M)
wr('tabs/castle/index.jsx', CASTLE_IMPORTS + castle_body)

# ─── heroes tab ───
HEROES_IMPORTS = """import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import SkillIcon from '../components/SkillIcon';
import { HelpButton, InfoTip } from '../components/InfoTooltip';
import { StarRow, TabTitleRow } from '../components/shared';
import { BackpackModal } from '../modals/BackpackModal';
import {
  HEROES_CATALOG, HERO_LOCAL, heroCodexPortraitSrc, heroCodexFrameClass,
  catalogCodexFrameClass, CLASS_SYNERGY,
} from '../data/heroesCatalog';
import {
  CODEX_FILTERS, RARITY_LABEL, RARITY_STARS, STAT_GROWTH,
  CDX_STAT_MAX, CDX_STAT_CLR, CDX_STAT_ICON, CDX_STAT_NAME,
  STAT_MAX, STAT_COLOR, TAB_ICONS,
} from '../app/constants';
import { legacyBackpackFromItems, filterBackpackGearGrid } from '../utils/backpackItems';
import { fmt } from '../app/gameUtils';

"""
heroes_body = exp_funcs(sl(3087, 3328)) + exp_funcs(sl(3476, 3573)) + exp_funcs(sl(3873, 4096))
wr('tabs/heroes/index.jsx', HEROES_IMPORTS + heroes_body)

# ─── battle tab ───
BATTLE_IMPORTS = """import React, { useState, useEffect, useCallback, useMemo } from 'react';
import BattleScene from '../components/BattleScene';
import PvpSeasonPanel from '../components/PvpSeasonPanel';
import LeaderboardsPanel from '../components/LeaderboardsPanel';
import NavIcon from '../components/NavIcon';
import { HelpButton, InfoTip } from '../components/InfoTooltip';
import { TabTitleRow, HeroCard } from '../components/shared';
import { HEROES_CATALOG, HERO_LOCAL, heroThumbSrc } from '../data/heroesCatalog';
import {
  TAB_ICONS, WORLDS, PATH_POSITIONS, PVE_FLOOR_VISIBLE, BOSS_FLOOR_IMAGES,
  TOWER_VISIBLE_RANGE,
} from '../app/constants';
import {
  fmt, bossImageForFloor, floorPreviewImage, isLockedFloor, getStageEnemies,
} from '../app/gameUtils';
import { api } from '../utils/api.js';

"""
battle_body = exp_funcs(sl(4101, 4986))
wr('tabs/battle/index.jsx', BATTLE_IMPORTS + battle_body)

# ─── misc tabs ───
MISC_IMPORTS = """import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { shareInviteLink } from '../platform';
import NavIcon from '../components/NavIcon';
import EquipSprite from '../components/EquipSprite';
import Web3TokenPanel from '../components/Web3TokenPanel';
import PvpSeasonPanel from '../components/PvpSeasonPanel';
import LeaderboardsPanel from '../components/LeaderboardsPanel';
import { HelpButton, InfoTip } from '../components/InfoTooltip';
import { TabTitleRow, HeroCard } from '../components/shared';
import { ChestRewardModal } from '../modals/ChestRewardModal';
import {
  HEROES_CATALOG, HERO_LOCAL, heroThumbSrc, heroCodexPortraitSrc, resolveLordAvatar,
} from '../data/heroesCatalog';
import {
  TAB_ICONS, TELEGRAM_BOT_USERNAME, EQUIP_SLOTS, EQUIP_META, RARITY_CRAFT,
  CHEST_TAB_TYPES, CHEST_ICON_PATHS, CHEST_REWARD_META, RES_ICON_PATHS,
  TERRITORY_TYPES_UI, TERRITORY_MAX_SLOTS_UI, TERRITORY_GUARDS, GUILD_EMBLEMS,
} from '../app/constants';
import {
  fmt, equipImageSrc, formatEquipSpecial, calcEquipBonus, calcEquipSpecials,
  resolveEquipmentFromUser, formatDailyQuestReward,
} from '../app/gameUtils';
import { resolveBackpackItemDisplay, filterBackpackGearGrid, CHEST_META } from '../utils/backpackItems';
import { api } from '../utils/api.js';

"""
misc_body = (
    exp_funcs(sl(1568, 2100)) + exp_funcs(sl(3574, 3827)) +
    exp_funcs(sl(5016, 5655))
)
wr('tabs/misc.jsx', MISC_IMPORTS + misc_body)

# ─── new App.jsx ───
APP = '''import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getUserId, getTelegramProfile, getReferralFromStartParam, getTelegramInitData } from './platform';
import TorchFlames from './components/TorchFlames';
import { computeProgressGoals } from './utils/progressGoals';
import { api, setSessionToken } from './utils/api.js';
import EQUIPMENT_CATALOG_LOCAL from './data/equipment.json';
import { resolveLordAvatar } from './data/heroesCatalog';
import { SCENE_META, TUTORIAL_STEPS, EXPEDITION_DURATION_MS } from './app/constants';
import { fmt, normalizeAppError, calcEquipBonus, calcEquipSpecials, resolveEquipmentFromUser, canShowDailyLogin } from './app/gameUtils';
import { Embers, ModalSheet, SoonModal, MailModal, TopPanel, TabTransition, TabBackBar, BottomNav, ResourceFloatLayer } from './components/shared';
import {
  CastleHubScreen, CastleHubTab, CastleRoomShell, CastleUpgradesSection,
  CastleDisplaySection, InstituteSection, AltarPanel, ForgeTab,
} from './tabs/castle/index';
import { HeroesTab } from './tabs/heroes/index';
import { BattleTab } from './tabs/battle/index';
import {
  ProfileTab, BackpackTab, ChestTab, TerritoryTab, ShopTab, RatingTab, GuildTab, EventsTab,
} from './tabs/misc';
import {
  TutorialOverlay, DailyLoginModal, OfflineIncomeModal, WelcomeTicketsModal, IntroScreen,
} from './modals';

export default function App() {
''' + sl(6047, 6959)

wr('App.jsx', APP)
print('Done!')
