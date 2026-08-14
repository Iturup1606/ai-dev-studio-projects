import React, { useRef, useState } from 'react';
import ForgingSection from '../components/ForgingSection';
import ReforgeSection from '../components/ReforgeSection';
import { fmt, normalizeAppError, EQUIP_META } from '../app/gameUiShared';
import { useI18n } from '../i18n';
import { MATERIAL_RARITY_META, CRAFT_MATERIALS, MATERIAL_CRAFT_RECIPES } from '../utils/backpackItems';
import { equipName, materialName, materialDesc, recipeName, recipeDesc, craftedEffect } from '../utils/equipText';
import { materialAsset, forgeAsset } from '../utils/imageAssets';
import ForgeAltar from '../components/ForgeAltar';
import { forgeDiscount } from '../utils/forgeDiscount';
import ResourceIcon from '../components/ResourceIcon';
import NavIcon from '../components/NavIcon';
import { api } from '../utils/api.js';
import EQUIPMENT_CATALOG_LOCAL from '../data/equipment.json';
import TabTitleRow from '../components/TabTitleRow';
import { TAB_ICONS } from '../constants/tabIcons';

// Требуемый уровень ЗДАНИЯ КУЗНИЦЫ для крафта по редкости (синхронно с backend
// CRAFT_RARITY_FORGE_LVL в server.js).

// ── Кузница / крафт ──────────────────────────────────────────
const MATERIAL_RARITY_ORDER = ['common', 'rare', 'epic'];

function formatDustReward(reward, t) {
  if (!reward || typeof reward !== 'object') return '';
  const parts = [];
  if (reward.gold) parts.push(`${fmt(reward.gold)}🪙`);
  if (reward.crystals) parts.push(`${reward.crystals}💎`);
  if (reward.summonCards) parts.push(`${reward.summonCards}🃏`);
  return parts.join(' · ') || t('common.reward');
}

function MaterialInventoryGrid({ materials, materialsCatalog, rarityColors }) {
  const { t } = useI18n();
  const groups = MATERIAL_RARITY_ORDER.map((rarity) => {
    const items = Object.entries(materialsCatalog)
      .filter(([, meta]) => (meta.rarity || 'common') === rarity)
      .map(([id, meta]) => ({ id, ...meta, count: materials?.[id] || 0 }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'));
    return { rarity, items };
  }).filter((g) => g.items.length > 0);

  const totalOwned = Object.values(materials || {}).reduce((s, n) => s + (n || 0), 0);

  return (
    <div className="material-inventory">
      <div className="material-inventory__header">
        <h4 className="section-title">{t('material.warehouse')}</h4>
        <span className="material-inventory__total">{t('material.total', { n: totalOwned })}</span>
      </div>
      {groups.map(({ rarity, items }) => {
        const rarityMeta = MATERIAL_RARITY_META[rarity] || MATERIAL_RARITY_META.common;
        const rarityColor = rarityColors?.[rarity] || rarityMeta.color;
        return (
          <div key={rarity} className="material-inventory__group">
            <p className="material-inventory__group-title" style={{ color: rarityColor }}>{rarityMeta.labelKey ? t(rarityMeta.labelKey) : rarityMeta.label}</p>
            <div className="material-inventory__grid">
              {items.map((mat) => (
                <div
                  key={mat.id}
                  className={`material-inventory__cell ${mat.count > 0 ? '' : 'material-inventory__cell--empty'}`}
                  style={{ '--mat-rarity-color': rarityColor }}
                  title={materialDesc(t, mat.id, mat.descriptionKey ? t(mat.descriptionKey) : mat.description) || materialName(t, mat.id, mat.nameKey ? t(mat.nameKey) : mat.name)}
                >
                  <span className="material-inventory__icon">
                    <img src={materialAsset(mat.id)} alt="" className="material-inventory__img" />
                  </span>
                  <span className="material-inventory__name">{materialName(t, mat.id, mat.nameKey ? t(mat.nameKey) : mat.name)}</span>
                  <span className="material-inventory__count">×{mat.count}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MaterialEconomyExtras({ userId, resources, materials, craftConfig, heroDust, onUserUpdate, onMsg }) {
  const { t } = useI18n();
  const sellPrices = craftConfig?.sellPrices || {};
  const sellRatio = craftConfig?.sellRatio ?? 0.4;
  const reforgeCost = craftConfig?.reforgeCost ?? 5;
  const epicReforgeCost = craftConfig?.epicReforgeCost ?? 8;
  const dustCost = craftConfig?.dustExchangeCost ?? 1800;
  const dustReward = craftConfig?.dustExchangeReward || { gold: 3500, crystals: 25, summonCards: 1 };
  const materialsCatalog = craftConfig?.materials || CRAFT_MATERIALS;
  const [busy, setBusy] = useState(false);
  const [rareSource, setRareSource] = useState('silver_shard');
  const [epicTarget, setEpicTarget] = useState('boss_heart');

  const matName = (id) => materialName(t, id, materialsCatalog[id]?.name || id);


  async function run(action, body) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await api(action, { userId, ...body });
      onUserUpdate(data.user);
      if (data.gold != null) onMsg?.(`+${data.gold} 🪙`);
      else if (data.gained != null) onMsg?.(`+${data.gained} ${matName(data.materialId)}`);
      else if (data.reward) onMsg?.(t('material.received', { reward: formatDustReward(data.reward, t) }));
      else onMsg?.(t('common.done'));
    } catch (e) {
      onMsg?.(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  const sellableMats = Object.entries(materials || {})
    .filter(([id, n]) => n > 0 && sellPrices[id])
    .sort((a, b) => b[1] - a[1]);

  return (
    <div className="material-economy-extras">
      <h4 className="section-title" style={{ marginTop: 14 }}>{t('material.reforgeTitle')}</h4>
      <div className="material-economy-extras__row">
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (materials?.iron_ore || 0) < reforgeCost}
          onClick={() => run('/api/craft/reforge', { materialId: 'iron_ore', times: 1 })}>
          {t('material.reforgeCommon', { n: reforgeCost })}
        </button>
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (heroDust || 0) < dustCost}
          onClick={() => run('/api/dust/exchange', {})}>
          {t('material.dustExchange', { n: dustCost, reward: formatDustReward(dustReward, t) })}
        </button>
      </div>
      <div className="material-economy-extras__row" style={{ marginTop: 8 }}>
        <select value={rareSource} onChange={(e) => setRareSource(e.target.value)} disabled={busy} aria-label={t('material.rareSelectAria')}>
          {['silver_shard', 'blood_crystal', 'rune_shard', 'magic_essence'].map((id) => (
            <option key={id} value={id}>{matName(id)} ×{materials?.[id] || 0}</option>
          ))}
        </select>
        <span>→</span>
        <select value={epicTarget} onChange={(e) => setEpicTarget(e.target.value)} disabled={busy} aria-label={t('material.epicSelectAria')}>
          {['boss_heart', 'ancient_seal', 'dragon_shard', 'dark_relic'].map((id) => (
            <option key={id} value={id}>{matName(id)}</option>
          ))}
        </select>
        <button type="button" className="btn-tiny material-economy-btn"
          disabled={busy || (materials?.[rareSource] || 0) < epicReforgeCost}
          onClick={() => run('/api/craft/reforge-epic', { materialId: rareSource, targetMaterialId: epicTarget, times: 1 })}>
          {t('material.reforgeEpic', { n: epicReforgeCost })}
        </button>
      </div>

      {sellableMats.length > 0 && (
        <>
          <h4 className="section-title" style={{ marginTop: 14 }}>{t('material.sellTitle')}</h4>
          <div className="material-economy-extras__sell">
            {sellableMats.map(([id, n]) => {
              const amount = Math.min(n, 5);
              const gold = Math.round((sellPrices[id] || 10) * amount * sellRatio);
              return (
                <button key={id} type="button" className="btn-tiny material-economy-btn" disabled={busy}
                  onClick={() => run('/api/craft/sell-material', { materialId: id, amount })}>
                  {materialsCatalog[id]?.icon || '🧪'} {matName(id)} ×{amount} (~{gold}🪙)
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function MaterialCraftSection({ materials, onCraft, craftMsg, craftConfig, userId, resources, heroDust, onUserUpdate, craftBuffs }) {
  const recipes = craftConfig?.recipes?.length ? craftConfig.recipes : MATERIAL_CRAFT_RECIPES;
  const materialsCatalog = craftConfig?.materials || CRAFT_MATERIALS;
  const rarityColors = craftConfig?.rarityColors || Object.fromEntries(
    Object.entries(MATERIAL_RARITY_META).map(([k, v]) => [k, v.color]),
  );
  const [localMsg, setLocalMsg] = useState('');
  const { t } = useI18n();

  function canAfford(cost) {
    return !Object.entries(cost).some(([k, v]) => (materials?.[k] || 0) < v);
  }

  const displayMsg = craftMsg || localMsg;

  return (
    <div className="material-craft-section">
      {craftBuffs?.length > 0 && (
        <div className="craft-buffs-banner">
          <p className="craft-buffs-banner__title">{t('buffs.active')}</p>
          {craftBuffs.map((b) => (
            <p key={b.id} className="craft-buffs-banner__item">
              {b.icon || '✨'} {b.name} — {t('buffs.battlesLeft', { n: b.battlesLeft })} · {b.description}
            </p>
          ))}
        </div>
      )}
      <MaterialInventoryGrid
        materials={materials}
        materialsCatalog={materialsCatalog}
        rarityColors={rarityColors}
      />
      <MaterialEconomyExtras
        userId={userId}
        resources={resources}
        materials={materials}
        craftConfig={craftConfig}
        heroDust={heroDust}
        onUserUpdate={onUserUpdate}
        onMsg={setLocalMsg}
      />
      {displayMsg && <p className="forge-msg">{displayMsg}</p>}
      <h4 className="section-title" style={{ marginTop: 14 }}>{t('material.recipes')}</h4>
      <div className="material-craft-list">
        {recipes.map((recipe) => {
          const rarityMeta = MATERIAL_RARITY_META[recipe.rarity] || MATERIAL_RARITY_META.common;
          const rarityColor = rarityColors[recipe.rarity] || rarityMeta.color;
          const affordable = canAfford(recipe.cost);
          return (
            <div
              key={recipe.id}
              className={`material-craft-card material-craft-card--${recipe.rarity}`}
              style={{ '--craft-rarity-color': rarityColor }}
            >
              <div className="material-craft-card__icon">{recipe.icon}</div>
              <div className="material-craft-card__body">
                <p className="material-craft-card__name">{recipeName(t, recipe.id, recipe.nameKey ? t(recipe.nameKey) : recipe.name)}</p>
                <p className="material-craft-card__rarity" style={{ color: rarityColor }}>{rarityMeta.labelKey ? t(rarityMeta.labelKey) : rarityMeta.label}</p>
                {(recipe.effectDesc || craftedEffect(t, recipe.id, '')) ? (
                  <p className="material-craft-card__effect">⚔️ {craftedEffect(t, recipe.id, recipe.effectDesc)}</p>
                ) : (recipe.descriptionKey || recipe.description) ? (
                  <p className="material-craft-card__desc">{recipeDesc(t, recipe.id, recipe.descriptionKey ? t(recipe.descriptionKey) : recipe.description)}</p>
                ) : null}
                <div className="material-craft-card__cost">
                  {Object.entries(recipe.cost).map(([matId, need]) => {
                    const meta = materialsCatalog[matId] || { icon: '🧪', name: matId, image: null };
                    const have = materials?.[matId] || 0;
                    return (
                      <span key={matId} className={`material-craft-cost${have >= need ? ' material-craft-cost--ok' : ' material-craft-cost--low'}`} title={materialName(t, matId, meta.nameKey ? t(meta.nameKey) : meta.name)}>
                        <img
                          className="material-craft-cost__icon"
                          src={materialAsset(matId)}
                          alt=""
                          onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'inline'); }}
                        />
                        <span className="material-craft-cost__emoji" style={{ display: 'none' }}>{meta.icon}</span>
                        {' '}{have}/{need}
                      </span>
                    );
                  })}
                </div>
              </div>
              <button
                type="button"
                className={`btn-tiny material-craft-card__btn ${affordable ? '' : 'forge-btn-locked'}`}
                onClick={() => affordable && onCraft(recipe)}
              >
                {affordable ? t('material.craft') : t('material.noMaterials')}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// 1.9.0: три раздела кузницы листаются свайпом и стрелками — «Снаряжение»
// (алтарь случайного крафта), «Материалы», «Амулеты».
// 1.9.38: добавлен раздел «Ковка» — лестница улучшения предметов +1…+10.
// 1.9.71: добавлен раздел «Перековка» — перекат характеристик готового предмета.
const SUB_TABS = ['gear', 'forging', 'reforge', 'materials', 'amulets'];
const SUB_TAB_LABEL = {
  gear: 'forge.tabGearShort',
  forging: 'forge.tabForgingShort',
  reforge: 'forge.tabReforgeShort',
  materials: 'forge.tabMaterialsShort',
  amulets: 'forge.tabAmuletsShort',
};
const SWIPE_MIN_PX = 48;

export default function ForgeTab({ heroes = [], resources, recipes, onCraftRandom, onReveal, ownedIds = [], onMaterialCraft, materials, craftConfig, kuznitsaLevel, userId, onUserUpdate, lordLevel, heroDust, craftBuffs, forgeLevels = {}, equipmentRolls = {}, embedded = false }) {
  const { t } = useI18n();
  const [craftMsg,   setCraftMsg]   = useState('');
  const [subTab, setSubTab]         = useState('gear');
  const swipeRef = useRef(null);

  function shiftSubTab(dir) {
    const i = SUB_TABS.indexOf(subTab);
    const next = SUB_TABS[(i + dir + SUB_TABS.length) % SUB_TABS.length];
    setSubTab(next);
  }

  function onTouchStart(e) {
    const touch = e.touches?.[0];
    swipeRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function onTouchEnd(e) {
    const start = swipeRef.current;
    const touch = e.changedTouches?.[0];
    swipeRef.current = null;
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    // Горизонтальный свайп — только если он явно длиннее вертикального,
    // иначе это обычная прокрутка страницы.
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    shiftSubTab(dx < 0 ? 1 : -1);
  }

  // Скидка кузницы — общий помощник с ForgeAltar и сервером (forgeDiscount.js).
  const discount = forgeDiscount(kuznitsaLevel);
  const recipesList = recipes?.length ? recipes : EQUIPMENT_CATALOG_LOCAL;

  async function handleMaterialCraft(recipe) {
    try {
      await onMaterialCraft(recipe);
      setCraftMsg(t('forge.crafted', { name: recipe.nameKey ? t(recipe.nameKey) : equipName(t, recipe) }));
    } catch (e) {
      setCraftMsg(e.message || t('forge.craftError'));
    }
    setTimeout(()=>setCraftMsg(''),2500);
  }

  const body = (
    <div className="forge-swipe" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {!embedded && (
        <TabTitleRow titleImg={TAB_ICONS.forge} title={t('forge.title')} helpId="tabs.forge" />
      )}

      {/* Шапка-«плита»: КУЗНИЦА · СНАРЯЖЕНИЕ ‹ › — листается стрелками и свайпом. */}
      <div className="forge-subnav" style={{ backgroundImage: `url(${forgeAsset('header-plate')})` }}>
        <button type="button" className="forge-subnav__arrow" onClick={() => shiftSubTab(-1)} aria-label={t('forge.prevSection')}>
          <img src={forgeAsset('arrow-left')} alt="" />
        </button>
        <span className="forge-subnav__title">
          <span className="forge-subnav__forge">{t('forge.title')}</span>
          <span className="forge-subnav__section">{t(SUB_TAB_LABEL[subTab])}</span>
        </span>
        <button type="button" className="forge-subnav__arrow" onClick={() => shiftSubTab(1)} aria-label={t('forge.nextSection')}>
          <img src={forgeAsset('arrow-right')} alt="" />
        </button>
      </div>
      <div className="forge-subnav__dots" aria-hidden="true">
        {SUB_TABS.map((s) => <i key={s} className={s === subTab ? 'is-on' : ''} />)}
      </div>

      {subTab === 'forging' ? (
        <ForgingSection
          heroes={heroes}
          userId={userId}
          resources={resources}
          ownedIds={ownedIds}
          recipes={recipes}
          equipmentRolls={equipmentRolls}
          forgeLevels={forgeLevels}
          materials={materials}
          onUserUpdate={onUserUpdate}
        />
      ) : subTab === 'reforge' ? (
        <ReforgeSection
          heroes={heroes}
          userId={userId}
          ownedIds={ownedIds}
          recipes={recipes}
          equipmentRolls={equipmentRolls}
          materials={materials}
          craftConfig={craftConfig}
          onUserUpdate={onUserUpdate}
        />
      ) : subTab === 'amulets' ? (
        /* 1.9.67 (решение владельца): раздел закрыт до доработки.
           Жалоба игрока nobrakes: «покупал печать несколько раз, золото списало,
           а осталось Lv.0/10». Пока причина не найдена, покупка недоступна —
           золото терять нельзя. Раздел остаётся на месте с пометкой «Скоро»,
           чтобы игроки видели: он в работе, а не исчез. */
        <div className="relics-wrap amulets-soon">
          <p className="amulets-soon__badge">{t('soon.text')}</p>
          <p className="amulets-soon__text">{t('forge.amuletsSoon')}</p>
        </div>
      ) : subTab === 'materials' ? (
        <MaterialCraftSection
          materials={materials}
          onCraft={handleMaterialCraft}
          craftMsg={craftMsg}
          craftConfig={craftConfig}
          userId={userId}
          resources={resources}
          heroDust={heroDust}
          onUserUpdate={onUserUpdate}
          craftBuffs={craftBuffs}
        />
      ) : (
      <>
      {discount > 0 && (
        <div className="forge-discount-banner">
          {t('forge.discount', { level: kuznitsaLevel, pct: Math.round(discount * 100) })}
        </div>
      )}

      {/* Главный экран крафта — алтарь «случайный предмет 1 из 3». */}
      <ForgeAltar
        recipes={recipesList}
        resources={resources}
        materials={materials}
        ownedIds={ownedIds}
        kuznitsaLevel={kuznitsaLevel}
        onCraftRandom={onCraftRandom}
        onReveal={onReveal}
      />

      </>
      )}
    </div>
  );

  if (embedded) return body;
  return <div className="tab-content">{body}</div>;
}
