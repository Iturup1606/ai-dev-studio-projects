import React, { useState, useEffect } from 'react';
import { useI18n } from '../i18n';
import { filterBackpackGearGrid, resolveBackpackItemDisplay, CRAFT_MATERIALS, MATERIAL_RARITY_META, BOSS_CHEST_IDS, CHEST_META, EQUIP_SELL_GOLD } from '../utils/backpackItems';
import { HEROES_CATALOG, HERO_LOCAL } from '../data/heroesCatalog';
import EquipSprite from '../components/EquipSprite';
import { RES_ICON_PATHS, fmt } from '../app/gameUiShared';
import { uiAsset, materialAsset } from '../utils/imageAssets';
import { IS_DEV } from '../app/appConstants';
import { api } from '../utils/api.js';
import { EquipCraftReveal } from '../components/EquipCraftReveal';

export default function BackpackTab({ backpackGrid, backpackSlots, backpackUsed, backpackItems, materials, heroDust = 0, bloodRubies = 0, craftConfig, resources, equipmentCatalog, equipmentRolls, equipped, onExpand, onUseCrafted, onEquip, onUnequip, onSell, craftBuffs, userId, onUserUpdate, onError }) {
  const { t } = useI18n();
  const [bpTab, setBpTab] = useState('items');
  const [selected, setSelected] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    setSelected(null);
  }, [bpTab]);

  const allSlots = filterBackpackGearGrid(backpackGrid);
  const itemSlots = Array.from({ length: backpackSlots }, (_, i) => allSlots[i] || null);

  // Точная формула бэкенда backpackExpandCost: roundNice(500 * 2^N, 50), N = (slots-40)/10.
  // На потолке BACKPACK_MAX_SLOTS (100) бэкенд отдаёт expandCost: null — показываем «Максимум».
  const BACKPACK_MAX_SLOTS_UI = 100;
  const expandMaxed = backpackSlots >= BACKPACK_MAX_SLOTS_UI;
  const expandPurchases = Math.max(0, Math.round((backpackSlots - 40) / 10));
  const expandCost = expandMaxed ? null : Math.round(500 * Math.pow(2, expandPurchases) / 50) * 50;
  const used = backpackUsed ?? allSlots.filter(Boolean).length;

  const displayCtx = { heroesCatalog: HEROES_CATALOG, heroLocal: HERO_LOCAL, equipmentCatalog, equipmentRolls, craftConfig };
  const selectedDisplay = selected && selected.type !== 'card' && selected.type !== 'summon'
    ? resolveBackpackItemDisplay(selected, displayCtx)
    : null;

  // Одетый предмет остаётся в рюкзаке; ищем слот, в котором он сейчас стоит.
  // equipped — это { слот: объект-предмет | null }, поэтому сравниваем по .id.
  const selectedItemId = selectedDisplay?.recipe?.id || selectedDisplay?.id || null;
  const equippedSlot = selectedItemId && equipped
    ? Object.keys(equipped).find((s) => {
      const e = equipped[s];
      const eid = e && typeof e === 'object' ? e.id : e;
      return eid === selectedItemId;
    })
    : null;
  const selectedIsEquipped = !!equippedSlot;

  async function handleEquipFromBackpack() {
    const recipe = selectedDisplay?.recipe || (selectedDisplay?.id ? { id: selectedDisplay.id, name: selectedDisplay.name, slot: selectedDisplay.subtitle } : null);
    if (!recipe?.id || actionBusy) return;
    setActionBusy(true);
    try {
      await onEquip?.(recipe);
      setSelected(null);
    } catch (e) {
      onError?.(e);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleUnequipFromBackpack() {
    if (!equippedSlot || actionBusy) return;
    setActionBusy(true);
    try {
      await onUnequip?.(equippedSlot);
      setSelected(null);
    } catch (e) {
      onError?.(e);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSellFromBackpack() {
    const recipe = selectedDisplay?.recipe || (selectedDisplay?.id ? { id: selectedDisplay.id } : null);
    if (!recipe?.id || actionBusy) return;
    setActionBusy(true);
    try {
      await onSell?.(recipe);
      setSelected(null);
    } catch (e) {
      onError?.(e);
    } finally {
      setActionBusy(false);
    }
  }

  const materialsCatalog = craftConfig?.materials || CRAFT_MATERIALS;

  const allMaterialEntries = Object.entries(materialsCatalog)
    .map(([id, meta]) => ({ id, ...meta, count: materials?.[id] || 0 }))
    .sort((a, b) => (a.rarity || '').localeCompare(b.rarity || '') || a.name.localeCompare(b.name));

  async function handleUseCraftedFromBackpack() {
    if (!selected?.id || selected.type !== 'crafted' || actionBusy || !onUseCrafted) return;
    setActionBusy(true);
    try {
      await onUseCrafted(selected.id);
      setSelected(null);
    } catch (e) {
      onError?.(e);
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="backpack-tab">
      {craftBuffs?.length > 0 && (
        <div className="craft-buffs-banner craft-buffs-banner--backpack">
          <p className="craft-buffs-banner__title">{t('buffs.active')}</p>
          {craftBuffs.map((b) => (
            <p key={b.id} className="craft-buffs-banner__item">{b.icon || '✨'} {b.name} — {t('buffs.battlesLeft', { n: b.battlesLeft })}</p>
          ))}
        </div>
      )}
      <div className="backpack-tab__vault">
        <header className="backpack-tab__header">
          <div className="backpack-tab__title-row">
            <h1 className="backpack-tab__title">🎒 {t('nav.backpack')}</h1>
            <span className="backpack-tab__capacity">{used} / {backpackSlots}</span>
          </div>
          <div className="backpack-tab__capacity-bar" aria-hidden>
            <span style={{ width: `${Math.min(100, Math.round((used / Math.max(1, backpackSlots)) * 100))}%` }} />
          </div>
          <button
            type="button"
            className="btn-tiny backpack-tab__expand"
            disabled={expandMaxed || (resources.crystals || 0) < expandCost}
            onClick={onExpand}
          >
            {expandMaxed ? t('backpack.expandMax') : t('backpack.expand', { n: expandCost })}
          </button>
        </header>

        <div className="backpack-inner-tabs" role="tablist" aria-label={t('backpack.tabsAria')}>
          <button type="button" role="tab" aria-selected={bpTab === 'items'} className={`backpack-tab-btn ${bpTab === 'items' ? 'backpack-tab-btn--active' : ''}`} onClick={() => setBpTab('items')}>{t('backpack.tabItems')}</button>
          <button type="button" role="tab" aria-selected={bpTab === 'materials'} className={`backpack-tab-btn ${bpTab === 'materials' ? 'backpack-tab-btn--active' : ''}`} onClick={() => setBpTab('materials')}>{t('backpack.tabMaterials')}</button>
        </div>

        <div className="backpack-tab__content">
          {bpTab === 'items' && (
            <div className="backpack-tab__grid" role="list" aria-label={t('backpack.gridAria')}>
              {Array.from({ length: backpackSlots }, (_, i) => {
                const item = itemSlots[i] || null;
                const display = item ? resolveBackpackItemDisplay(item, displayCtx) : null;
                const slotClass = [
                  'backpack-slot',
                  item ? 'backpack-slot--filled' : 'backpack-slot--empty',
                  display?.isEquipment ? `backpack-slot--equip backpack-slot--rarity-${display.rarity || 'common'}` : '',
                  item?.type === 'crafted' ? `backpack-slot--crafted backpack-slot--rarity-${display?.rarity || 'common'}` : '',
                  item?.type === 'chest' ? 'backpack-slot--chest' : '',
                  item?.type === 'material' ? 'backpack-slot--material' : '',
                ].filter(Boolean).join(' ');
                return (
                  <button
                    key={i}
                    type="button"
                    role="listitem"
                    className={slotClass}
                    style={display?.rarityColor ? { '--slot-rarity-color': display.rarityColor, '--slot-rarity-glow': display.rarityGlow } : undefined}
                    onClick={() => item && setSelected(item)}
                    aria-label={display ? `${display.nameKey ? t(display.nameKey) : display.name} ×${item.count}` : t('backpack.emptySlot', { n: i + 1 })}
                  >
                    {display ? (
                      <>
                        {display.isEquipment && (
                          <span className="backpack-slot__slot-badge" aria-hidden>{display.slotIcon}</span>
                        )}
                        <span className={`backpack-slot__icon ${display.isEquipment ? 'backpack-slot__icon--equip' : ''}`}>
                          {display.image ? (
                            <EquipSprite src={display.image} variant="backpack" className="backpack-slot__equip-img" />
                          ) : (
                            <span className="backpack-slot__emoji">{display.emoji || display.icon || '📦'}</span>
                          )}
                        </span>
                        {item.count > 1 && <span className="backpack-slot__count">×{item.count}</span>}
                      </>
                    ) : (
                      <span className="backpack-slot__empty-mark" aria-hidden />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {bpTab === 'materials' && (
            <div className="backpack-materials-grid">
              <p className="backpack-materials-grid__title">{t('backpack.specialMaterials')}</p>
              <div className="backpack-material-card backpack-material-card--special">
                <span className="backpack-material-card__icon">
                  <img src={RES_ICON_PATHS.heroDust} alt="" />
                </span>
                <div className="backpack-material-card__info">
                  <span className="backpack-material-card__name">{t('resources.heroDust')}</span>
                  <span className="backpack-material-card__rarity">{t('backpack.dustDesc')}</span>
                </div>
                <b className="backpack-material-card__count">×{fmt(heroDust)}</b>
              </div>
              <div className="backpack-material-card backpack-material-card--ruby">
                <span className="backpack-material-card__icon">
                  <img src={RES_ICON_PATHS.bloodRubies} alt="" />
                </span>
                <div className="backpack-material-card__info">
                  <span className="backpack-material-card__name">{t('resources.bloodRubies')}</span>
                  <span className="backpack-material-card__rarity">{t('backpack.rubyDesc')}</span>
                </div>
                <b className="backpack-material-card__count">×{fmt(bloodRubies)}</b>
              </div>
              <p className="backpack-materials-grid__title backpack-materials-grid__title--craft">{t('backpack.forgeMaterials')}</p>
              {allMaterialEntries.map((m) => {
                const rarityMeta = MATERIAL_RARITY_META[m.rarity] || MATERIAL_RARITY_META.common;
                return (
                  <div
                    key={m.id}
                    className={`backpack-material-card backpack-material-card--${m.rarity} ${m.count > 0 ? '' : 'backpack-material-card--empty'}`}
                    style={{ '--mat-rarity-color': rarityMeta.color, '--mat-rarity-glow': rarityMeta.glow }}
                  >
                    <span className="backpack-material-card__icon">
                      <img src={m.image ? uiAsset(m.image) : materialAsset(m.id)} alt="" loading="lazy" decoding="async" />
                    </span>
                    <div className="backpack-material-card__info">
                      <span className="backpack-material-card__name">{m.nameKey ? t(m.nameKey) : m.name}</span>
                      <span className="backpack-material-card__rarity">{rarityMeta.labelKey ? t(rarityMeta.labelKey) : rarityMeta.label}</span>
                    </div>
                    <b className="backpack-material-card__count">×{m.count}</b>
                  </div>
                );
              })}
            </div>
          )}

        </div>

        {IS_DEV && userId && (
          <div className="dev-craft-panel">
            <p className="dev-craft-panel__title">🛠 Dev: боссы</p>
            <div className="dev-craft-panel__btns">
              {['normal', 'enhanced', 'world'].map((tier) => (
                <button key={tier} type="button" className="btn-tiny" onClick={async () => {
                  try {
                    const data = await api('/api/dev/boss-victory', { userId, tier });
                    onUserUpdate(data.user);
                  } catch (e) { onError?.(e); }
                }}>Босс {tier}</button>
              ))}
              {BOSS_CHEST_IDS.map((id) => (
                <button key={id} type="button" className="btn-tiny" onClick={async () => {
                  try {
                    const data = await api('/api/dev/boss-victory', { userId, chestId: id });
                    onUserUpdate(data.user);
                  } catch (e) { onError?.(e); }
                }}>+{CHEST_META[id]?.icon}</button>
              ))}
            </div>
          </div>
        )}
      </div>

      {selectedDisplay?.isEquipment && (
        <EquipCraftReveal
          item={{
            ...(selectedDisplay.recipe || { id: selectedDisplay.id, name: selectedDisplay.name, rarity: selectedDisplay.rarity }),
            roll: selectedDisplay.roll,
          }}
          onClose={() => setSelected(null)}
          onEquip={handleEquipFromBackpack}
          onUnequip={handleUnequipFromBackpack}
          isEquipped={selectedIsEquipped}
          onSell={handleSellFromBackpack}
          sellGold={EQUIP_SELL_GOLD[selectedDisplay.rarity] || 400}
          equipBusy={actionBusy}
          sellBusy={actionBusy}
        />
      )}

      {selectedDisplay && !selectedDisplay.isEquipment && (
        <div className="backpack-detail" onClick={() => setSelected(null)}>
          <div
            className={`backpack-detail__panel ${selectedDisplay.isEquipment ? `backpack-detail__panel--equip backpack-detail__panel--rarity-${selectedDisplay.rarity || 'common'}` : ''}`}
            style={selectedDisplay.rarityColor ? { '--slot-rarity-color': selectedDisplay.rarityColor, '--slot-rarity-glow': selectedDisplay.rarityGlow } : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" className="backpack-detail__close" onClick={() => setSelected(null)}>✕</button>
            <div className={`backpack-detail__icon ${selectedDisplay.isEquipment ? 'backpack-detail__icon--equip' : ''}`}>
              {selectedDisplay.isEquipment && selectedDisplay.image ? (
                <EquipSprite src={selectedDisplay.image} variant="backpack" className="backpack-detail__equip-img" />
              ) : (
                <span>{selectedDisplay.emoji || selectedDisplay.icon}</span>
              )}
              {selectedDisplay.isEquipment && (
                <span className="backpack-detail__slot-badge">{selectedDisplay.slotIcon}</span>
              )}
            </div>
            <h3 className="backpack-detail__name" style={selectedDisplay.rarityColor ? { color: selectedDisplay.rarityColor } : undefined}>
              {selectedDisplay.nameKey ? t(selectedDisplay.nameKey) : selectedDisplay.name}
            </h3>
            <p className="backpack-detail__sub">
              {selectedDisplay.isEquipment ? (
                <>
                  <span className="backpack-detail__rarity">{selectedDisplay.rarityLabelKey ? t(selectedDisplay.rarityLabelKey) : selectedDisplay.rarityLabel}</span>
                  {' · '}{selectedDisplay.subtitleKey ? t(selectedDisplay.subtitleKey) : selectedDisplay.subtitle}
                  {selectedDisplay.reqLevel ? ` · ${t('backpack.reqLevel', { n: selectedDisplay.reqLevel })}` : ''}
                  {' · ×'}{selected.count}
                </>
              ) : (
                <>{selectedDisplay.subtitleKey ? t(selectedDisplay.subtitleKey) : selectedDisplay.subtitle}{selectedDisplay.rarityLabel ? ` · ${selectedDisplay.rarityLabelKey ? t(selectedDisplay.rarityLabelKey) : selectedDisplay.rarityLabel}` : ''} · ×{selected.count}</>
              )}
            </p>
            {(selectedDisplay.descriptionKey || selectedDisplay.description) && (
              <p className="backpack-detail__hint">{selectedDisplay.descriptionKey ? t(selectedDisplay.descriptionKey) : selectedDisplay.description}</p>
            )}
            {selectedDisplay.bonusText && (
              <p className="backpack-detail__bonus">{selectedDisplay.bonusText} · {t('equipment.squadWide')}</p>
            )}
            {selectedDisplay.specialType ? (
              <p className="backpack-detail__special">✦ +{selectedDisplay.specialPct}% {t(`ui.special.${selectedDisplay.specialType}`)}</p>
            ) : selectedDisplay.specialText && (
              <p className="backpack-detail__special">✦ {selectedDisplay.specialText}</p>
            )}
            {selectedDisplay.isEquipment && (
              <p className="backpack-detail__hint">{t('backpack.equipInForge')}</p>
            )}
            {selected?.type === 'crafted' && (
              <>
                <p className="backpack-detail__hint">{t('backpack.consumableHint')}</p>
                <button
                  type="button"
                  className="btn-primary backpack-detail__use-btn"
                  disabled={actionBusy}
                  onClick={handleUseCraftedFromBackpack}
                >
                  {actionBusy ? '…' : t('common.apply')}
                </button>
              </>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
