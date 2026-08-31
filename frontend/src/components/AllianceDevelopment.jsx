import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { allianceIcon } from '../utils/allianceAssetsV3';
import './alliance-theme.css';
import './AllianceDevelopment.css';

/**
 * «Развитие → Здания» — рестайл по эталону mockups/buildings.html.
 *
 * Панель «Опыт альянса» (круг уровня, полоса прогресса, «N / M · до уровня K»)
 * и аккордеон-карточки зданий: иконка в круге, название + «Ур. N», краткая
 * строка, в раскрытой — эффект, параметры следующего уровня, чипы стоимости
 * и золотая кнопка «Улучшить». Раскрыта ОДНА карточка — та, что выбрал игрок;
 * порядок карточек при раскрытии не меняется (раскрывается на месте).
 *
 * Стоимости считаются той же формулой, что на сервере (alliance-config
 * buildingUpgradeCost / buildingCrystalCost): baseCost × costScale^level.
 * Конфиг приезжает с /api/alliance/config, чтобы формула не разъезжалась
 * с бэкендом. Логика прежняя — поменялась только подача.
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

export default function AllianceDevelopment({
  guild,
  config,
  canManage,
  busy,
  error = '',
  onUpgradeBuilding,
}) {
  const { t } = useI18n();
  const [openId, setOpenId] = useState('council_hall');

  const buildings = Object.values(config?.buildings || {});
  // Порядок карточек статичный: раскрытие НЕ выносит карточку наверх —
  // перестановка под пальцем теряла место, где был игрок.
  const ordered = buildings;
  const level = guild.level || 1;
  const xpPct = guild.gloryXpNext
    ? Math.min(100, Math.round(((guild.gloryXp || 0) / guild.gloryXpNext) * 100))
    : 100;

  return (
    <div className="al-dev">

      {/* Опыт альянса: круг уровня, полоса и «N / M · до уровня K». */}
      <section className="al-dev__level alt-panel">
        <span className="al-dev__level-badge">{level}</span>
        <div className="al-dev__level-body">
          <h2 className="al-dev__level-title">{t('alliance.dev.xp')}</h2>
          <div
            className="alt-progress"
            role="progressbar"
            aria-valuenow={Math.floor(guild.gloryXp || 0)}
            aria-valuemin={0}
            aria-valuemax={Math.floor(guild.gloryXpNext || 0)}
          >
            <i style={{ width: `${xpPct}%` }} />
          </div>
          <div className="al-dev__level-num">
            {fmt(guild.gloryXp || 0)} / {fmt(guild.gloryXpNext || 0)} · {t('alliance.dev.toLevel', { n: level + 1 })}
          </div>
        </div>
      </section>

      <div className="alt-diamond" aria-hidden />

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
              className="al-dev__card"
              aria-expanded="false"
              onClick={() => setOpenId(b.id)}
            >
              <span className="al-dev__card-artcell">
                <img className="al-dev__card-art" src={allianceIcon(BUILDING_ART[b.id] || 'building-council')} alt="" aria-hidden />
              </span>
              <span className="al-dev__card-main">
                <span className="al-dev__card-title">
                  <b>{name}</b>
                  <em>{t('alliance.dev.lvl', { n: lvl })}</em>
                  <span className="al-dev__chevron" aria-hidden>▾</span>
                </span>
                {summary && (
                  <span className="al-dev__card-sub">
                    {summary.label} <b>{summary.value}</b>
                  </span>
                )}
              </span>
            </button>
          );
        }

        // Раскрытая карточка: заголовок сворачивает, кнопка улучшения — своя.
        return (
          <article key={b.id} className="al-dev__card is-open">
            <div className="al-dev__card-head">
              <span className="al-dev__card-artcell">
                <img className="al-dev__card-art" src={allianceIcon(BUILDING_ART[b.id] || 'building-council')} alt="" aria-hidden />
              </span>
              <div className="al-dev__card-main">
                <button
                  type="button"
                  className="al-dev__card-title"
                  aria-expanded="true"
                  onClick={() => setOpenId(null)}
                >
                  <b>{name}</b>
                  <em>{t('alliance.dev.lvl', { n: lvl })}</em>
                  <span className="al-dev__chevron" aria-hidden>▴</span>
                </button>
                {summary && (
                  <span className="al-dev__card-sub">
                    {summary.label} <b>{summary.value}</b>
                  </span>
                )}
              </div>
            </div>
            <div className="al-dev__card-more">
              {maxed ? (
                <p className="al-dev__card-sub al-dev__maxed">{t('alliance.hq.maxLevel')}</p>
              ) : (
                <>
                  {/* Что именно даёт улучшение — прямым текстом (просьба
                      владельца: «надо видеть, что даёт улучшение»). */}
                  <p className="al-dev__card-effect">
                    {b.descKey ? t(b.descKey) : b.desc}
                  </p>
                  <p className="al-dev__card-sub">
                    {t('alliance.dev.nextLevel', { n: lvl + 1 })}
                    {summary && <> · {summary.label} <b>{summary.value}</b></>}
                  </p>
                  <div className="alt-costs">
                    {COST_ORDER.filter((k) => cost?.[k] > 0).map((k) => (
                      <span
                        key={k}
                        className={`alt-chip al-dev__cost${k === 'crystals' ? ' al-dev__cost--premium' : ''}${(guild.treasury?.[k] || 0) < cost[k] ? ' is-lack' : ''}`}
                      >
                        <ResourceIcon type={k} size="sm" />
                        <b>{fmt(cost[k])}</b>
                      </span>
                    ))}
                  </div>
                  {/* Ошибка улучшения — в раскрытой карточке, у кнопки: внизу
                      экрана её никто не видел («тапаю — ничего не происходит»). */}
                  {error && <p className="al-dev__error sheet-error">{error}</p>}
                  {canManage && (
                    <button
                      type="button"
                      className="al-dev__upgrade alt-btn alt-btn--gold"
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
