import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../app/gameUiShared';
import { equipImageSrc } from '../utils/backpackItems';
import { equipName } from '../utils/equipText';
import { forgeAsset } from '../utils/imageAssets';
import { craftGroup, craftPool, poolCost, poolMaterials, RANDOM_CRAFT_SLOTS, RANDOM_CRAFT_RARITIES } from '../utils/craftPool';
import { applyForgeDiscount } from '../utils/forgeDiscount';

/**
 * Шанс удачного крафта по редкости — зеркало серверных GEAR_CRAFT_CHANCE
 * (backend/economy.js). Здесь он только ПОКАЗЫВАЕТСЯ: бросок делает сервер,
 * клиент ничего не решает. Расхождение чисел закреплено тестом.
 */
const CRAFT_CHANCE = { common: 0.95, uncommon: 0.95, rare: 0.82, epic: 0.72, legendary: 0.65 };
const LUCK_STONE_ID = 'steady_hand_stone';
import EquipSprite from './EquipSprite';
import ResourceIcon from './ResourceIcon';
import EquipItemDetail from './EquipCraftReveal';
import './ForgeAltar.css';

// Требуемый уровень ЗДАНИЯ КУЗНИЦЫ по редкости — зеркало backend
// CRAFT_RARITY_FORGE_LVL.
const FORGE_RARITY_LEVEL = { common: 1, uncommon: 3, rare: 5, epic: 7, legendary: 10, mythic: 13 };

const SLOT_ICON = {
  weapon: 'slot-weapon', armor: 'slot-armor', helm: 'slot-helm', boots: 'slot-boots', ring: 'slot-ring',
};

// Позиции на макете: три рамки вокруг руны (верх / низ-слева / низ-справа).
const FRAME_POS = ['top', 'left', 'right'];
// Цвет всегда стоит на своём месте, как на макете: золотой сверху, фиолетовый
// слева, красный справа — иначе кандидаты «прыгают» при смене слота.
const COLOR_ORDER = { gold: 0, violet: 1, red: 2 };

const SPIN_STEP_MS = 110;
const SPIN_MIN_MS = 900;

/**
 * Экран кузницы по концепт-макету: слот снизу, редкость слева, три кандидата
 * вокруг руны и ковка СЛУЧАЙНОГО предмета из них.
 *
 * Вся геометрия — доли от фонового арта (941×1480), поэтому экран одинаково
 * собирается на любой ширине: см. ForgeAltar.css.
 */
export default function ForgeAltar({
  recipes = [],
  resources = {},
  materials = {},
  ownedIds = [],
  kuznitsaLevel = 1,
  onCraftRandom,
  onReveal,
}) {
  const { t } = useI18n();
  const [slot, setSlot] = useState('weapon');
  const [rarity, setRarity] = useState('common');
  const [busy, setBusy] = useState(false);
  const [spinIdx, setSpinIdx] = useState(-1);
  const [msg, setMsg] = useState('');
  const [preview, setPreview] = useState(null);
  const timers = useRef([]);

  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);



  const group = useMemo(() => craftGroup(recipes, slot, rarity), [recipes, slot, rarity]);
  const pool = useMemo(() => craftPool(recipes, slot, rarity, ownedIds), [recipes, slot, rarity, ownedIds]);
  const ordered = useMemo(() => group
    .slice()
    .sort((a, b) => (COLOR_ORDER[a.color] ?? 9) - (COLOR_ORDER[b.color] ?? 9))
    .map((recipe, idx) => ({ recipe, pos: FRAME_POS[idx] || 'top' })), [group]);

  // Скидка кузницы — общий помощник с ForgeTab и сервером (см. forgeDiscount.js).
  // Здесь была своя копия формулы, и после снижения потолка 60% → 25% витрина
  // показывала цену меньше той, что списывал сервер.
  const cost = useMemo(() => applyForgeDiscount(poolCost(pool), kuznitsaLevel), [pool, kuznitsaLevel]);
  const needMaterials = useMemo(() => poolMaterials(pool), [pool]);

  const forgeNeed = FORGE_RARITY_LEVEL[rarity] || 1;
  const forgeLocked = (kuznitsaLevel || 1) < forgeNeed;
  const poolEmpty = pool.length === 0;
  const affordable = !Object.entries(cost).some(([res, need]) => (resources?.[res] || 0) < need)
    && !Object.entries(needMaterials).some(([mat, need]) => (materials?.[mat] || 0) < need);
  const canCraft = !busy && !forgeLocked && !poolEmpty && affordable;

  function flash(text) {
    setMsg(text);
    const id = setTimeout(() => setMsg(''), 2600);
    timers.current.push(id);
  }

  // Камень верной руки: +10% к шансу, сгорает при любом исходе.
  const stoneCount = Number(materials?.steady_hand_stone || 0);
  const [useStone, setUseStone] = useState(false);
  const baseChance = CRAFT_CHANCE[rarity] ?? CRAFT_CHANCE.common;
  const shownChance = Math.min(0.99, baseChance + (useStone && stoneCount > 0 ? 0.10 : 0));

  async function craft() {
    if (!canCraft || typeof onCraftRandom !== 'function') return;
    setBusy(true);
    setSpinIdx(0);
    const startedAt = Date.now();
    // Барабан крутится, пока идёт запрос; останавливаем не раньше SPIN_MIN_MS,
    // чтобы анимация не мигала на быстром ответе.
    const spin = setInterval(() => setSpinIdx((i) => (i + 1) % Math.max(1, ordered.length)), SPIN_STEP_MS);
    try {
      const data = await onCraftRandom(slot, rarity, useStone);
      const wait = Math.max(0, SPIN_MIN_MS - (Date.now() - startedAt));
      await new Promise((resolve) => { const id = setTimeout(resolve, wait); timers.current.push(id); });
      clearInterval(spin);
      const landed = ordered.findIndex((o) => o.recipe.id === data?.pickedId);
      setSpinIdx(landed >= 0 ? landed : -1);
      const id = setTimeout(() => {
        setSpinIdx(-1);
        // Ковка может не удаться: ресурсы и материалы сгорают, предмета нет.
        // Молча вернуть игрока к кнопке нельзя — он решит, что игра съела клик.
        if (data?.failed) {
          flash(t('forge.craftFailed', { chance: Math.round((data.chance || 0) * 100) }));
          return;
        }
        onReveal?.(data?.item);
      }, 420);
      timers.current.push(id);
    } catch (e) {
      clearInterval(spin);
      setSpinIdx(-1);
      flash(e?.message || t('forge.craftError'));
    } finally {
      setBusy(false);
    }
  }

  const chancePct = Math.round(shownChance * 100);

  const ctaLabel = forgeLocked
    ? `🔒 ${t('forge.needForgeLevel', { level: forgeNeed })}`
    : poolEmpty
      ? t('forge.altarPoolEmpty')
      : affordable
        ? t('forge.altarCraft')
        : t('forge.notEnoughRes');

  return (
    <div className="forge-altar-wrap">
      <div className="forge-altar" style={{ backgroundImage: `url(${forgeAsset('altar-bg')})` }}>
        <div className="fa-rarity" role="group" aria-label={t('forge.altarRarityAria')}>
          {RANDOM_CRAFT_RARITIES.map((r) => {
            const need = FORGE_RARITY_LEVEL[r] || 1;
            const locked = (kuznitsaLevel || 1) < need;
            return (
              <button
                key={r}
                type="button"
                className={`fa-rarity__btn fa-rarity__btn--${r} ${rarity === r ? 'is-active' : ''} ${locked ? 'is-locked' : ''}`}
                onClick={() => setRarity(r)}
              >
                {t(`forge.rarity.${r}`)}
                {locked && <span className="fa-rarity__lock">🔒{need}</span>}
              </button>
            );
          })}
        </div>

        {/* Связка рамок, как на макете: три отрезка, обрезанные по краям рамок,
            чтобы линия не въезжала в квадраты. Концы гаснут градиентом. */}
        <svg className="fa-triangle" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="faTriFade" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#ff4a2e" stopOpacity="0.08" />
              <stop offset="0.5" stopColor="#ff6a3a" stopOpacity="0.55" />
              <stop offset="1" stopColor="#ff4a2e" stopOpacity="0.08" />
            </linearGradient>
          </defs>
          <line className="fa-triangle__line" x1="43.9" y1="18.3" x2="29.0" y2="36.2" />
          <line className="fa-triangle__line" x1="56.3" y1="18.3" x2="71.0" y2="36.2" />
          <line className="fa-triangle__line" x1="33.5" y1="43.7" x2="66.5" y2="43.7" />
        </svg>

        {ordered.map(({ recipe, pos }, i) => {
          const owned = ownedIds.includes(recipe.id);
          return (
            <button
              key={recipe.id}
              type="button"
              className={`fa-frame fa-frame--${pos} fa-frame--c-${recipe.color || 'none'} ${owned ? 'is-owned' : ''} ${spinIdx === i ? 'is-spinning' : ''}`}
              onClick={() => setPreview(recipe)}
              title={equipName(t, recipe)}
            >
              <EquipSprite src={equipImageSrc(recipe)} className="fa-frame__img" />
              {/* Три кандидата = три цвета комплекта: красный/золотой/фиолетовый. */}
              {recipe.color && <span className="fa-frame__color">{t(`gearSet.${recipe.color}`)}</span>}
              {owned && <span className="fa-frame__owned">{t('forge.altarOwned')}</span>}
            </button>
          );
        })}

        <div className={`fa-rune ${busy ? 'is-busy' : ''}`} aria-hidden="true">
          {spinIdx >= 0 && ordered[spinIdx]
            ? <EquipSprite src={equipImageSrc(ordered[spinIdx].recipe)} className="fa-rune__img" />
            : <span className="fa-rune__mark">?</span>}
        </div>

        <p className="fa-label">{t('forge.altarRandomOf', { n: pool.length || group.length })}</p>

        <div className="fa-cost" aria-label={t('forge.costAria')}>
          {Object.entries(cost).map(([res, amount]) => {
            const have = resources?.[res] || 0;
            return (
              <span key={res} className={`fa-cost__item${have < amount ? ' is-low' : ''}`}>
                <ResourceIcon type={res} size="xs" />
                <b>{fmt(amount)}</b>
              </span>
            );
          })}
          {Object.entries(needMaterials).map(([mat, amount]) => {
            const have = materials?.[mat] || 0;
            return (
              <span key={mat} className={`fa-cost__item${have < amount ? ' is-low' : ''}`}>
                <img src={`/images/materials/${mat}.webp`} alt="" className="fa-cost__mat" onError={(e) => { e.target.style.display = 'none'; }} />
                <b>{have}/{amount}</b>
              </span>
            );
          })}
          {!Object.keys(cost).length && <span className="fa-cost__item">—</span>}
        </div>

        {/* Шанс и камень — прямо над кнопкой: игрок должен видеть риск ДО того,
            как заплатит, иначе неудача выглядит как съеденный клик. */}
        <div className="fa-chance">
          <span className="fa-chance__label">{t('forge.chanceLabel')}</span>
          <b className={`fa-chance__value${chancePct >= 90 ? ' is-high' : chancePct >= 75 ? ' is-mid' : ' is-low'}`}>
            {chancePct}%
          </b>
          <label className={`fa-chance__stone${stoneCount ? '' : ' is-empty'}`} title={t('forge.stoneHint')}>
            <input
              type="checkbox"
              checked={useStone && stoneCount > 0}
              disabled={!stoneCount || busy}
              onChange={(e) => setUseStone(e.target.checked)}
            />
            <span>🎯 +10% · {stoneCount}</span>
          </label>
        </div>

        <button type="button" className={`fa-craft ${canCraft ? '' : 'is-locked'}`} disabled={!canCraft} onClick={craft}>
          {busy ? t('forge.altarForging') : ctaLabel}
        </button>

        <div className="fa-tabs" role="tablist" aria-label={t('forge.altarSlotAria')}>
          {RANDOM_CRAFT_SLOTS.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={slot === s}
              className={`fa-tabs__btn ${slot === s ? 'is-active' : ''}`}
              onClick={() => setSlot(s)}
            >
              <img src={forgeAsset(SLOT_ICON[s])} alt="" className="fa-tabs__icon" />
              <span className="fa-tabs__label">{t(`equip.${s}`)}</span>
            </button>
          ))}
        </div>
      </div>

      <p className="fa-hint">{msg || t('forge.altarHint')}</p>

      {preview && (
        <EquipItemDetail
          recipe={preview}
          roll={null}
          onClose={() => setPreview(null)}
          showActions={false}
        />
      )}
    </div>
  );
}
