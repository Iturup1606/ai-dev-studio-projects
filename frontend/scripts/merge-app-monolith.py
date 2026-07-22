#!/usr/bin/env python3
"""Merge split App.jsx modules back into a single App.jsx (monolith)."""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
OUT = SRC / "App.jsx"

MERGE_FILES = [
    SRC / "app" / "constants.js",
    SRC / "app" / "gameUtils.js",
    SRC / "components" / "shared" / "Embers.jsx",
    SRC / "components" / "shared" / "StarRow.jsx",
    SRC / "components" / "shared" / "ResourceFloatLayer.jsx",
    SRC / "components" / "shared" / "TabTransition.jsx",
    SRC / "components" / "shared" / "TabBackBar.jsx",
    SRC / "components" / "shared" / "TabTitleRow.jsx",
    SRC / "components" / "shared" / "SoonModal.jsx",
    SRC / "components" / "shared" / "ModalSheet.jsx",
    SRC / "components" / "shared" / "MailModal.jsx",
    SRC / "components" / "shared" / "ResourceBar.jsx",
    SRC / "components" / "shared" / "LordStrip.jsx",
    SRC / "components" / "shared" / "BottomNav.jsx",
    SRC / "components" / "shared" / "TopPanel.jsx",
    SRC / "components" / "shared" / "HeroCard.jsx",
    SRC / "tabs" / "castle" / "summon.jsx",
    SRC / "modals" / "IntroScreen.jsx",
    SRC / "modals" / "DailyLoginModal.jsx",
    SRC / "modals" / "OfflineIncomeModal.jsx",
    SRC / "modals" / "WelcomeTicketsModal.jsx",
    SRC / "modals" / "ChestRewardModal.jsx",
    SRC / "modals" / "BackpackModal.jsx",
    SRC / "tabs" / "castle" / "index.jsx",
    SRC / "tabs" / "battle" / "index.jsx",
    SRC / "tabs" / "heroes" / "index.jsx",
    SRC / "tabs" / "misc.jsx",
]

CANONICAL_IMPORTS = """\
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { getUserId, getTelegramProfile, getReferralFromStartParam, getTelegramInitData, shareInviteLink } from './platform';
import { api, setSessionToken } from './utils/api.js';
import { computeProgressGoals } from './utils/progressGoals';
import { resolveBackpackItemDisplay, legacyBackpackFromItems, filterBackpackGearGrid, CHEST_META } from './utils/backpackItems';
import { SHOP_PACKAGES } from './data/shopPackages';
import EQUIPMENT_CATALOG_LOCAL from './data/equipment.json';
import {
  HEROES_CATALOG, HERO_LOCAL, heroThumbSrc, heroCodexPortraitSrc, heroCodexFrameClass,
  catalogCodexFrameClass, CLASS_SYNERGY, resolveLordAvatar,
} from './data/heroesCatalog';
import NavIcon from './components/NavIcon';
import SkillIcon from './components/SkillIcon';
import EquipSprite from './components/EquipSprite';
import BattleScene from './components/BattleScene';
import PvpSeasonPanel from './components/PvpSeasonPanel';
import LeaderboardsPanel from './components/LeaderboardsPanel';
import Web3TokenPanel from './components/Web3TokenPanel';
import HomeHubAtmosphere from './components/HomeHubAtmosphere';
import WalletConnectChip from './components/WalletConnectChip';
import ProgressGoalsPanel from './components/ProgressGoalsPanel';
import TorchFlames from './components/TorchFlames';
import { HelpButton, InfoTip, useInfo } from './components/InfoTooltip';
"""


def strip_all_imports(text: str) -> str:
    lines = text.splitlines()
    out: list[str] = []
    i = 0
    while i < len(lines):
        if lines[i].strip().startswith("import "):
            while i < len(lines) and not lines[i].rstrip().endswith(";"):
                i += 1
            i += 1
            continue
        out.append(lines[i])
        i += 1
    return "\n".join(out).strip()


def strip_exports(text: str) -> str:
    text = re.sub(r"^export\s+default\s+function\s+App\b", "function App", text, flags=re.M)
    text = re.sub(r"^export\s+function\s+", "function ", text, flags=re.M)
    text = re.sub(r"^export\s+const\s+", "const ", text, flags=re.M)
    text = re.sub(r"^export\s+\{[^}]+\};?\s*$", "", text, flags=re.M)
    return text


def section_label(path: Path) -> str:
    return f"// ── {path.relative_to(SRC)} ──"


def load_orchestrator() -> str:
    broken = OUT.read_text(encoding="utf-8")
    m = re.search(r"(^function App\(\) \{[\s\S]*?)\n\nexport default App;", broken, re.M)
    if not m:
        raise SystemExit("Could not find function App() in existing App.jsx")
    return strip_all_imports(m.group(1).strip())


def main() -> None:
    sections: list[str] = []

    for path in MERGE_FILES:
        body = strip_all_imports(path.read_text(encoding="utf-8"))
        body = strip_exports(body)
        sections.append(f"\n{section_label(path)}\n{body}\n")

    orchestrator = load_orchestrator()

    out = (
        CANONICAL_IMPORTS
        + "\n// ============================================================\n"
        + "//  AGE OF BLOOD — monolithic App (merged from split modules)\n"
        + "// ============================================================\n"
        + "\n".join(sections)
        + "\n"
        + orchestrator
        + "\n\nexport default App;\n"
    )
    OUT.write_text(out, encoding="utf-8")
    print(f"Wrote {OUT} ({len(out.splitlines())} lines)")


if __name__ == "__main__":
    main()
