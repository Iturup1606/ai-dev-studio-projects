import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import NavIcon from './NavIcon';
import { allianceIcon } from '../utils/allianceAssetsV3';
import './AllianceDevelopment.css';

/**
 * «Развитие» альянса — раскладка по фону development-buildings-fullscreen (V3).
 *
 * Фон — СЕТКА: блок уровня с медальоном (32.3–43.7%), одна раскрытая карточка
 * (44.6–60.9%) и три свёрнутые строки ниже. Панель повторяет эти рамки
 * потоком с высотами в cqh (процентах высоты сцены), поэтому содержимое
 * попадает ровно в нарисованные места, а прокрутка не нужна — зданий ровно
 * четыре, и суммарная высота совпадает с фоном.
 *
 * Раскрыта ОДНА карточка — та, что выбрал игрок: она всегда занимает верхнюю
 * большую рамку, остальные идут под ней в исходном порядке конфига.
 *
 * Стоимости считаются той же формулой, что на сервере (alliance-config
 * buildingUpgradeCost / techResourceCost): baseCost × costScale^level. Конфиг
 * приезжает с /api/alliance/config, чтобы формула не разъезжалась с бэкендом.
 */

// Иконки зданий — по карте пакета: совет, академия, казначейство, казармы.
const BUILDING_ART = {
  council_hall: 'building-council',
  barracks: 'building-barracks',
  treasury: 'building-treasury',
  academy: 'building-academy',
};

// 1.9.32: славы прокачки в стоимости больше нет — только казна и алмазы.
const COST_ORDER = ['gold', 'wood', 'stone', 'iron', 'crystals'];

/** Краткая строка под названием карточки — как в макете. */
function buildingSummary(id, guild, t) {
  switch (id) {
    case 'council_hall':
      return { label: t('alliance.dev.summaryMembers'), value: `${guild.memberCount || 0} / ${guild.maxMembers || 0}` };
    case 'academy': {
      const levels = Object.values(guild.tech || {}).reduce((s, v) => s + (Number(v) || 0), 0);
      return { label: t('alliance.dev.summaryTech'), value: String(levels) };
    }
    case 'treasury':
      return { label: t('alliance.dev.summaryCapacity'), value: `+${((guild.buildings?.treasury || 1) - 1) * 5}%` };
    case 'barracks':
      return { label: t('alliance.dev.summaryBonus'), value: `+${guild.combatBonusPct || 0}%` };
    default:
      return null;
  }
}

import { useStageBox } from './useStageEditor';

export default function AllianceDevelopment({
  guild,
  config,
  canManage,
  busy,
  onUpgradeBuilding,
}) {
  const { t } = useI18n();
  // Правка поэлементно (1.9.34): у каждой подписи и иконки свой ключ.
  const { at, tab } = useStageBox();
  const [openId, setOpenId] = useState('council_hall');

  const buildings = Object.values(config?.buildings || {});
  // Раскрытая карточка — всегда первой, в большой рамке фона.
  const ordered = [...buildings].sort((a, b) => (a.id === openId ? -1 : b.id === openId ? 1 : 0));
  const xpPct = guild.gloryXpNext
    ? Math.min(100, Math.round(((guild.gloryXp || 0) / guild.gloryXpNext) * 100))
    : 100;

  return (
    <div className="al-dev">

      {/* Уровень альянса: медальон с цифрой и полоса опыта — своя рамка, а не
          нарисованная (замечание владельца: «цифра 1 не по середине, шкала
          опыта не там»). */}
      <div className="al-dev__level al-frame">
        <span className="al-dev__level-badge" data-edit-key={`${tab}.lvlBadge`} data-edit-inline="" style={at('lvlBadge', undefined)}>{guild.level}</span>
        <div className="al-dev__level-body">
          <p className="al-dev__level-title">
            <span data-edit-key={`${tab}.xpLabel`} data-edit-text="" style={at('xpLabel', undefined)}>{t('alliance.dev.xp')}</span>
            <span className="al-dev__level-num" data-edit-key={`${tab}.xpNum`} data-edit-text="" style={at('xpNum', undefined)}>{fmt(guild.gloryXp || 0)} / {fmt(guild.gloryXpNext || 0)}</span>
          </p>
          <div className="al-bar" data-edit-key={`${tab}.xpBar`} data-edit-inline="" style={at('xpBar', undefined)}>
            <i style={{ width: `${xpPct}%` }} />
          </div>
        </div>
      </div>

      {ordered.map((b) => {
        const lvl = guild.buildings?.[b.id] || 1;
        const maxed = lvl >= b.maxLevel;
        const scale = Math.pow(b.costScale || 1.4, lvl);
        // Алмазы включаются с уровня crystalCost.from и растут линейно —
        // повторяем формулу сервера (alliance-config.buildingCrystalCost).
        const nextLvl = lvl + 1;
        const cc = b.crystalCost;
        const crystals = cc?.perLevel && nextLvl >= cc.from ? cc.perLevel * (nextLvl - cc.from + 1) : 0;
        const cost = maxed ? null : {
          ...Object.fromEntries(
            Object.entries(b.baseCost || {}).map(([k, v]) => [k, Math.round(v * scale)]),
          ),
          ...(crystals ? { crystals } : {}),
        };
        const open = openId === b.id;
        const summary = buildingSummary(b.id, guild, t);
        const name = b.nameKey ? t(b.nameKey) : b.name;

        if (!open) {
          // Свёрнутая строка: вся карточка — кнопка раскрытия.
          return (
            <button
              key={b.id}
              type="button"
              className="al-dev__card al-frame"
              aria-expanded="false"
              onClick={() => setOpenId(b.id)}
            >
              <span className="al-dev__card-artcell">
                <NavIcon src={allianceIcon(BUILDING_ART[b.id] || 'building-council')} alt="" className="al-dev__card-art" data-edit-key={`${tab}.buildIcon`} data-edit-inline="" style={at('buildIcon', undefined)} />
              </span>
              <span className="al-dev__card-main">
                <span className="al-dev__card-title">
                  <b data-edit-key={`${tab}.buildName`} data-edit-text="" style={at('buildName', undefined)}>{name}</b>
                  <em data-edit-key={`${tab}.buildLvl`} data-edit-text="" style={at('buildLvl', undefined)}>{t('alliance.dev.lvl', { n: lvl })}</em>
                  <span className="al-dev__chevron" aria-hidden>⌄</span>
                </span>
                {summary && (
                  <span className="al-dev__card-sub" data-edit-key={`${tab}.buildSub`} data-edit-text="" style={at('buildSub', undefined)}>
                    {summary.label} <b>{summary.value}</b>
                  </span>
                )}
              </span>
            </button>
          );
        }

        // Раскрытая карточка: заголовок сворачивает, кнопка улучшения — своя.
        return (
          <article key={b.id} className="al-dev__card al-frame al-frame--active is-open">
            <span className="al-dev__card-artcell">
              <NavIcon src={allianceIcon(BUILDING_ART[b.id] || 'building-council')} alt="" className="al-dev__card-art" data-edit-key={`${tab}.buildIcon`} data-edit-inline="" style={at('buildIcon', undefined)} />
            </span>
            <div className="al-dev__card-main">
              <button
                type="button"
                className="al-dev__card-title"
                aria-expanded="true"
                onClick={() => setOpenId(null)}
              >
                <b data-edit-key={`${tab}.buildName`} data-edit-text="" style={at('buildName', undefined)}>{name}</b>
                <em data-edit-key={`${tab}.buildLvl`} data-edit-text="" style={at('buildLvl', undefined)}>{t('alliance.dev.lvl', { n: lvl })}</em>
                <span className="al-dev__chevron" aria-hidden>⌃</span>
              </button>
              {maxed ? (
                <p className="al-dev__card-sub al-dev__maxed">{t('alliance.hq.maxLevel')}</p>
              ) : (
                <>
                  {/* Что именно даёт улучшение — прямым текстом (просьба
                      владельца: «надо видеть, что даёт улучшение»). */}
                  <p className="al-dev__card-effect" data-edit-key={`${tab}.buildEffect`} data-edit-text="" style={at('buildEffect', undefined)}>
                    {b.descKey ? t(b.descKey) : b.desc}
                  </p>
                  <p className="al-dev__card-sub" data-edit-key={`${tab}.buildSub`} data-edit-text="" style={at('buildSub', undefined)}>
                    {t('alliance.dev.nextLevel', { n: lvl + 1 })}
                    {summary && <> · {summary.label} <b>{summary.value}</b></>}
                  </p>
                  <div className="al-dev__costs">
                    {COST_ORDER.filter((k) => cost?.[k] > 0).map((k) => (
                      <span key={k} className={`al-dev__cost${k === 'crystals' ? ' al-dev__cost--premium' : ''}`}>
                        <ResourceIcon type={k} size="sm" />
                        <b data-edit-key={`${tab}.buildCost`} data-edit-text="" style={at('buildCost', undefined)}>{fmt(cost[k])}</b>
                      </span>
                    ))}
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      className="al-dev__upgrade"
                      disabled={busy}
                      onClick={() => onUpgradeBuilding(b.id)}
                    >
                      {t('alliance.hq.upgrade')}
                    </button>
                  )}
                </>
              )}
            </div>
          </article>
        );
      })}

    </div>
  );
}
