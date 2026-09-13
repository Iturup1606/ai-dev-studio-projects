import React, { useState } from 'react';
import SkillInfoModal from './SkillInfoModal';
import { SKILL_MAX_LEVEL } from '../utils/skillStats';
import { RES_ICON_PATHS, fmt } from '../app/gameUiShared';

/**
 * Окно навыка героя с ценой прокачки — общее для списка «Навыки» и ряда иконок
 * на главной странице героя (заказ владельца 2026-09-13: «на главной у героев
 * при нажатии на навык должен отображаться сам навык»). Цена и потолок — от
 * сервера (hero.progression.skillCosts), как и в списке навыков.
 */
export default function HeroSkillModal({ hero, skill, onSkillUp, resources, onClose }) {
  const [busy, setBusy] = useState(false);
  if (!hero || !skill) return null;
  const opt = hero.progression?.skillCosts?.[skill.slot] || {};
  const maxed = !!opt.maxed || (skill.level ?? 0) >= SKILL_MAX_LEVEL;
  const cost = opt.crystals ?? null;
  const canAfford = cost == null || (resources?.crystals ?? 0) >= cost;
  return (
    <SkillInfoModal
      skill={skill}
      role={String(hero.combatRole || hero.role || '').toLowerCase()}
      heroLevel={hero.level}
      cost={cost != null ? fmt(cost) : null}
      costIcon={RES_ICON_PATHS.crystals}
      canAfford={canAfford}
      maxed={maxed}
      busy={busy}
      onUpgrade={async () => {
        if (maxed || !canAfford || busy || !onSkillUp) return;
        setBusy(true);
        try { await onSkillUp(hero.uid, skill.slot); } finally { setBusy(false); }
      }}
      onClose={onClose}
    />
  );
}
