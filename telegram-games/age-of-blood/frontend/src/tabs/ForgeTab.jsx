import React, { useState } from 'react';
import { fmt, normalizeAppError, findMissingSpendableResource, insufficientResourcesMessage, EQUIP_META, EQUIP_SLOTS } from '../app/gameUiShared';
import { useI18n } from '../i18n';
import { MATERIAL_RARITY_META, CRAFT_MATERIALS, MATERIAL_CRAFT_RECIPES, equipImageSrc } from '../utils/backpackItems';
import { materialAsset } from '../utils/imageAssets';
import ResourceIcon from '../components/ResourceIcon';
import { api } from '../utils/api.js';
import EQUIPMENT_CATALOG_LOCAL from '../data/equipment.json';
import TabTitleRow from '../components/TabTitleRow';
import { TAB_ICONS } from '../constants/tabIcons';
import { AmuletsSection } from './CastleTab';
import EquipSprite from '../components/EquipSprite';

// ── Кузница / крафт ──────────────────────────────────────────
const MATERIAL_RARITY_ORDER = ['common', 'rare', 'epic'];

function formatDustReward(reward) {
  if (!reward || typeof reward !== 'object') return '';
  const parts = [];
  if (reward.gold) parts.push(`${fmt(reward.gold)}🪙`);
  if (reward.crystals) parts.push(`${reward.crystals}💎`);
  if (reward.summonCards) parts.push(`${reward.summonCards}🃏`);
  return parts.join(' · ') || 'награда';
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
                  title={(mat.descriptionKey ? t(mat.descriptionKey) : mat.description) || (mat.nameKey ? t(mat.nameKey) : mat.name)}
                >
                  <span className="material-inventory__icon">
                    <img src={materialAsset(mat.id)} alt="" className="material-inventory__img" />
                  </span>
                  <span className="material-inventory__name">{mat.nameKey ? t(mat.nameKey) : mat.name}</span>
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
  const converters = craftConfig?.converters || {};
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

  const matName = (id) => materialsCatalog[id]?.name || id;

  const converterLabel = (resType) => {
    const c = converters[resType];
    if (!c) return null;
    const net = Math.max(1, Math.round(c.materialGain * (1 - (c.feePct || 0))));
    return (
      <span className="material-economy-btn__label">
        {fmt(c.resourceCost)} <ResourceIcon type={resType} size="xs" /> → {net} {matName(c.materialId)}
      </span>
    );
  };

  async function run(action, body) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await api(action, { userId, ...body });
      onUserUpdate(data.user);
      if (data.gold != null) onMsg?.(`+${data.gold} 🪙`);
      else if (data.gained != null) onMsg?.(`+${data.gained} ${matName(data.materialId)}`);
      else if (data.reward) onMsg?.(t('material.received', { reward: formatDustReward(data.reward) }));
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
      <h4 className="section-title">{t('material.convertTitle')}</h4>
      <p className="material-economy-extras__hint">{t('material.convertHint')}</p>
      <div className="material-economy-extras__row">
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (resources?.wood || 0) < (converters.wood?.resourceCost || 90)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'wood', batches: 1 })}>
          {converterLabel('wood') || t('material.convWood')}
        </button>
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (resources?.stone || 0) < (converters.stone?.resourceCost || 70)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'stone', batches: 1 })}>
          {converterLabel('stone') || t('material.convStone')}
        </button>
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (resources?.iron || 0) < (converters.iron?.resourceCost || 50)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'iron', batches: 1 })}>
          {converterLabel('iron') || t('material.convIron')}
        </button>
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (resources?.gold || 0) < (converters.gold?.resourceCost || 800)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'gold', batches: 1 })}>
          {converterLabel('gold') || t('material.convGold')}
        </button>
      </div>
      <p className="material-economy-extras__hint" style={{ marginTop: 6 }}>{t('material.leatherHint')}</p>

      <h4 className="section-title" style={{ marginTop: 14 }}>{t('material.reforgeTitle')}</h4>
      <div className="material-economy-extras__row">
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (materials?.iron_ore || 0) < reforgeCost}
          onClick={() => run('/api/craft/reforge', { materialId: 'iron_ore', times: 1 })}>
          {t('material.reforgeCommon', { n: reforgeCost })}
        </button>
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (heroDust || 0) < dustCost}
          onClick={() => run('/api/dust/exchange', {})}>
          {t('material.dustExchange', { n: dustCost, reward: formatDustReward(dustReward) })}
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
                <p className="material-craft-card__name">{recipe.nameKey ? t(recipe.nameKey) : recipe.name}</p>
                <p className="material-craft-card__rarity" style={{ color: rarityColor }}>{rarityMeta.labelKey ? t(rarityMeta.labelKey) : rarityMeta.label}</p>
                {recipe.effectDesc ? (
                  <p className="material-craft-card__effect">⚔️ {recipe.effectDesc}</p>
                ) : (recipe.descriptionKey || recipe.description) ? (
                  <p className="material-craft-card__desc">{recipe.descriptionKey ? t(recipe.descriptionKey) : recipe.description}</p>
                ) : null}
                <div className="material-craft-card__cost">
                  {Object.entries(recipe.cost).map(([matId, need]) => {
                    const meta = materialsCatalog[matId] || { icon: '🧪', name: matId, image: null };
                    const have = materials?.[matId] || 0;
                    return (
                      <span key={matId} className={`material-craft-cost${have >= need ? ' material-craft-cost--ok' : ' material-craft-cost--low'}`} title={meta.nameKey ? t(meta.nameKey) : meta.name}>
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

export default function ForgeTab({ resources, recipes, onCraft, onMaterialCraft, materials, craftConfig, kuznitsaLevel, userId, onUserUpdate, lordLevel, heroDust, craftBuffs, embedded = false }) {
  const { t } = useI18n();
  const [filterSlot, setFilterSlot] = useState('all');
  const [craftMsg,   setCraftMsg]   = useState('');
  const [craftBusy, setCraftBusy] = useState(false);
  const [subTab, setSubTab]         = useState('gear');
  const slots = ['all', ...EQUIP_SLOTS];

  const discount = Math.min(0.6, (kuznitsaLevel || 1) * 0.04);
  const recipesList = recipes?.length ? recipes : EQUIPMENT_CATALOG_LOCAL;
  const recipesFiltered = filterSlot === 'all' ? recipesList : recipesList.filter(r => r.slot === filterSlot);

  function discountedCost(cost) {
    const out = {};
    Object.entries(cost).forEach(([k, v]) => { out[k] = Math.round(v * (1 - discount)); });
    return out;
  }

  function canAfford(cost) {
    return !findMissingSpendableResource(resources, discountedCost(cost));
  }

  async function handleCraft(recipe) {
    if (craftBusy) return;
    if (!canAfford(recipe.cost)) {
      setCraftMsg(insufficientResourcesMessage(resources, discountedCost(recipe.cost), t));
      setTimeout(() => setCraftMsg(''), 2500);
      return;
    }
    setCraftBusy(true);
    try {
      await onCraft(recipe);
    } catch (e) {
      setCraftMsg(e.message || t('forge.craftError'));
      setTimeout(() => setCraftMsg(''), 2500);
    } finally {
      setCraftBusy(false);
    }
  }

  async function handleMaterialCraft(recipe) {
    try {
      await onMaterialCraft(recipe);
      setCraftMsg(t('forge.crafted', { name: recipe.nameKey ? t(recipe.nameKey) : recipe.name }));
    } catch (e) {
      setCraftMsg(e.message || t('forge.craftError'));
    }
    setTimeout(()=>setCraftMsg(''),2500);
  }

  const body = (
    <>
      {!embedded && (
        <TabTitleRow titleImg={TAB_ICONS.forge} title={t('forge.title')} helpId="tabs.forge" />
      )}

      <div className="castle-inner-tabs" style={{ marginBottom: 12 }}>
        <button type="button" className={`cit-btn ${subTab === 'gear' ? 'cit-active' : ''}`} onClick={() => setSubTab('gear')}>{t('forge.tabGear')}</button>
        <button type="button" className={`cit-btn ${subTab === 'materials' ? 'cit-active' : ''}`} onClick={() => setSubTab('materials')}>{t('forge.tabMaterials')}</button>
        <button type="button" className={`cit-btn ${subTab === 'amulets' ? 'cit-active' : ''}`} onClick={() => setSubTab('amulets')}>{t('forge.tabAmulets')}</button>
      </div>

      {subTab === 'amulets' ? (
        <AmuletsSection userId={userId} resources={resources} onUserUpdate={onUserUpdate} lordLevel={lordLevel} />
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

      <div className="forge-filter">
        {slots.map(s => (
          <button key={s} type="button" className={`cdx-filter-btn forge-filter-btn ${filterSlot === s ? 'cdx-filter-active' : ''}`}
            onClick={() => setFilterSlot(s)}>
            {s === 'all' ? t('common.all') : (
              <>
                <span className="forge-filter-btn__icon">{EQUIP_META[s].icon}</span>
                <span>{t(`equip.${s}`)}</span>
              </>
            )}
          </button>
        ))}
      </div>

      {craftMsg && <p className="forge-msg">{craftMsg}</p>}

      <div className={`forge-list ${embedded ? 'forge-list--room' : ''}`}>
        {!recipesFiltered.length && (
          <p className="forge-msg">{t('forge.loadingCatalog')}</p>
        )}
        {recipesFiltered.map(recipe => {
          const affordable = canAfford(recipe.cost);
          const imgSrc = equipImageSrc(recipe);

          const cost = discountedCost(recipe.cost || {});
          const statText = recipe.bonusText || recipe.affinityLabel || '';
          return (
            <div key={recipe.id} className={`forge-card forge-card-minimal forge-card-${recipe.rarity}`}>
              <div className="forge-card-thumb">
                <EquipSprite
                  src={imgSrc}
                  className="forge-card-img"
                  onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }}
                />
                <span className="forge-card-icon-fallback">{EQUIP_META[recipe.slot].icon}</span>
                {recipe.grade && <span className="forge-card-grade">{recipe.grade}</span>}
              </div>
              <p className="forge-card-name">{recipe.name}</p>
              {statText && <p className="forge-card-stat">{statText}</p>}
              <div className="forge-card-cost" aria-label={t('forge.costAria')}>
                {Object.entries(cost).map(([res, amount]) => {
                  const have = resources?.[res] || 0;
                  return (
                    <span key={res} className={`forge-card-cost__item${have < amount ? ' forge-card-cost__item--low' : ''}`}>
                      <ResourceIcon type={res} size="xs" /> {fmt(amount)}
                    </span>
                  );
                })}
              </div>
              <button
                type="button"
                className={`forge-card-craft-btn ${affordable && !craftBusy ? '' : 'forge-btn-locked'}`}
                disabled={craftBusy || !affordable}
                onClick={() => handleCraft(recipe)}
              >
                {affordable ? t('forge.craft') : t('forge.notEnoughRes')}
              </button>
            </div>
          );
        })}
      </div>
      </>
      )}
    </>
  );

  if (embedded) return body;
  return <div className="tab-content">{body}</div>;
}
