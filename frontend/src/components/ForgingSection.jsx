import React, { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { materialAsset } from '../utils/imageAssets';
import EquipSprite from './EquipSprite';
import { equipImageSrc } from '../utils/backpackItems';
import { gearOwnerMap, groupByOwner } from '../utils/gearOwners';

/**
 * Раздел «Ковка» (1.9.38).
 *
 * Долгая лестница поверх редкости: каждый предмет куётся с +1 до +10, каждый
 * уровень даёт +4% к характеристикам. Барьер — закалочные ядра: они падают
 * нечасто и не покупаются за ресурсы. Первые три уровня гарантированы, дальше
 * шанс падает с 85% до 30%; провал сжигает материалы, но НЕ откатывает уровень.
 */

/** Иконка закалочного ядра — валюты ковки. Раньше здесь стоял эмодзи 🔥. */
function CoreIcon({ className = 'forging-core-icon' }) {
  return <img src={materialAsset('temper_core')} alt="" className={className} />;
}

const MAX_FORGE_LEVEL = 10;
const GUARANTEED_UNTIL = 3;
const SUCCESS_CHANCE = [1, 1, 1, 0.85, 0.75, 0.65, 0.55, 0.45, 0.38, 0.3];
const RARITY_MULT = { common: 0.5, uncommon: 0.7, rare: 1, epic: 1.6, legendary: 2.4 };

function costFor(level, rarity) {
  const res = Math.round(250000 * Math.pow(1.45, level) * (RARITY_MULT[rarity] || 1));
  return {
    iron: res,
    stone: Math.round(res * 0.6),
    cores: Math.max(1, Math.floor(level / 2) + 1),
    crystals: level >= 6 ? 100 * (level - 5) : 0,
  };
}

export default function ForgingSection({ userId, resources, ownedIds, recipes, equipmentRolls, forgeLevels, materials, onUserUpdate, heroes = [] }) {
  const { t } = useI18n();
  const [busyId, setBusyId] = useState(null);
  const [msg, setMsg] = useState(null);
  // Витрина по героям (2.0.5, просьба игрока): у кого что надето. По умолчанию
  // включено — качают обычно то, что уже носят, а не то, что лежит в рюкзаке.
  const [byHero, setByHero] = useState(true);

  // 1.9.71: куётся ЭКЗЕМПЛЯР, а не рецепт. Два одинаковых меча — две записи
  // со своими уровнями ковки, поэтому список строится по инвентарю, а рецепт
  // подтягивается из ролла.
  const owned = useMemo(() => (ownedIds || []).map((itemUid) => {
    const recipeId = equipmentRolls?.[itemUid]?.recipeId || itemUid;
    const recipe = (recipes || []).find((r) => (r.id || r.outputId) === recipeId);
    return recipe ? { ...recipe, itemUid } : null;
  }).filter(Boolean), [ownedIds, recipes, equipmentRolls]);
  const cores = Number(materials?.temper_core || 0);
  const owners = useMemo(() => gearOwnerMap(heroes), [heroes]);
  // Группы «герой → его предметы»; в конце — то, что лежит в рюкзаке.
  const groups = useMemo(
    () => (byHero ? groupByOwner(owned, heroes) : [{ hero: null, items: owned, plain: true }]),
    [byHero, owned, heroes],
  );

  async function forge(item) {
    const id = item.itemUid || item.id || item.outputId;
    setBusyId(id);
    setMsg(null);
    try {
      const data = await api('/api/craft/forge', { userId, itemId: id });
      onUserUpdate?.(data.user);
      setMsg({
        ok: data.success,
        text: data.success
          ? t('forge.forging.success', { n: data.level })
          : t('forge.forging.fail', { pct: Math.round((data.chance || 0) * 100) }),
      });
    } catch (e) {
      setMsg({ ok: false, text: normalizeAppError(e, t) });
    }
    setBusyId(null);
  }

  // Выбор предмета: сначала витрина «что качать», потом карточка ковки.
  const [pickedId, setPickedId] = useState(null);
  const picked = owned.find((i) => i.itemUid === pickedId) || null;

  return (
    <div className="forging-section">
      <p className="forging-section__hint">
        {t('forge.forging.hint')}
        <b className="forging-section__cores"><CoreIcon /> {fmt(cores)}</b>
      </p>

      {msg && <p className={`forging-section__msg${msg.ok ? ' is-ok' : ' is-fail'}`}>{msg.text}</p>}

      {owned.length === 0 && <p className="empty-text">{t('forge.forging.empty')}</p>}

      {/* Витрина выбора: что качать. */}
      {owned.length > 0 && (
        <>
          <div className="forge-owner-switch" role="group" aria-label={t('forge.owner.sortAria')}>
            <button
              type="button"
              className={`forge-owner-switch__btn${byHero ? ' is-on' : ''}`}
              onClick={() => setByHero(true)}
            >
              {t('forge.owner.byHero')}
            </button>
            <button
              type="button"
              className={`forge-owner-switch__btn${byHero ? '' : ' is-on'}`}
              onClick={() => setByHero(false)}
            >
              {t('forge.owner.all')}
            </button>
          </div>

          {groups.map((group) => (
            <div key={group.hero?.uid || 'loose'} className="forge-owner-group">
              {!group.plain && (
                <p className="forge-owner-group__title">
                  {group.hero
                    ? t('forge.owner.wornBy', { name: group.hero.name })
                    : t('forge.owner.inBackpack')}
                  <span className="forge-owner-group__count">{group.items.length}</span>
                </p>
              )}
              <div className="forging-picker">
                {group.items.map((item) => {
                  const id = item.itemUid;
                  const lvl = Math.max(0, Math.floor(forgeLevels?.[id] || 0));
                  const owner = owners.get(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`forging-pick rarity-${item.rarity}${id === pickedId ? ' is-on' : ''}${lvl >= MAX_FORGE_LEVEL ? ' is-maxed' : ''}`}
                      onClick={() => { setPickedId(id === pickedId ? null : id); setMsg(null); }}
                    >
                      {/* 1.9.39 (жалоба владельца: «видны только надписи имеющихся
                          шмоток, а надо и сами шмотки показывать»). Витрина выбора
                          была текстовой — игрок опознаёт снаряжение по картинке, а
                          не по названию. */}
                      <span className="forging-pick__art">
                        <EquipSprite src={equipImageSrc(item)} alt="" variant="cell" />
                      </span>
                      <span className="forging-pick__name">{item.name}</span>
                      {/* В режиме «Все» заголовков групп нет, а «надет или лежит» —
                          первое, что нужно знать перед ковкой. Внутри групп имя
                          не повторяем: оно уже стоит заголовком. */}
                      {!byHero && owner && <span className="forging-pick__owner">{owner.name}</span>}
                      <span className="forging-pick__lvl">{lvl > 0 ? `+${lvl}` : '—'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </>
      )}

      {owned.length > 0 && !picked && (
        <p className="forging-section__choose">{t('forge.forging.choose')}</p>
      )}

      {picked && (() => {
        const item = picked;
        const id = item.itemUid;
        const lvl = Math.max(0, Math.floor(forgeLevels?.[id] || 0));
        const maxed = lvl >= MAX_FORGE_LEVEL;
        const cost = costFor(lvl, item.rarity);
        const chance = SUCCESS_CHANCE[Math.min(SUCCESS_CHANCE.length - 1, lvl)];
        const enough = cores >= cost.cores
          && (resources?.iron || 0) >= cost.iron
          && (resources?.stone || 0) >= cost.stone
          && (!cost.crystals || (resources?.crystals || 0) >= cost.crystals);
        return (
          <div className={`forging-row rarity-${item.rarity}`}>
            <div className="forging-row__head">
              <span className="forging-row__art">
                <EquipSprite src={equipImageSrc(item)} alt="" variant="cell" />
              </span>
              <b className="forging-row__name">{item.name}</b>
              {lvl > 0 && <span className="forging-row__lvl">+{lvl}</span>}
              <em className="forging-row__bonus">+{lvl * 4}%</em>
            </div>
            {maxed ? (
              <p className="forging-row__maxed">{t('forge.forging.maxed')}</p>
            ) : (
              <>
                <div className="forging-row__cost">
                  <span className="forging-row__cell"><CoreIcon className="forging-core-icon forging-core-icon--xs" />{cost.cores}</span>
                  <span className="forging-row__cell"><ResourceIcon type="iron" size="xs" />{fmt(cost.iron)}</span>
                  <span className="forging-row__cell"><ResourceIcon type="stone" size="xs" />{fmt(cost.stone)}</span>
                  {cost.crystals > 0 && (
                    <span className="forging-row__cell"><ResourceIcon type="crystals" size="xs" />{cost.crystals}</span>
                  )}
                </div>
                <div className="forging-row__actions">
                  <span className={`forging-row__chance${lvl < GUARANTEED_UNTIL ? ' is-safe' : ''}`}>
                    {lvl < GUARANTEED_UNTIL
                      ? t('forge.forging.guaranteed')
                      : t('forge.forging.chance', { pct: Math.round(chance * 100) })}
                  </span>
                  <button
                    type="button"
                    className="btn btn-gold forging-row__btn"
                    disabled={!enough || busyId === id}
                    onClick={() => forge(item)}
                  >
                    {busyId === id ? '…' : t('forge.forging.action', { n: lvl + 1 })}
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })()}
    </div>
  );
}
