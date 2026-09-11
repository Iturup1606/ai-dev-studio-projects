import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../app/gameUiShared';
import { equipImageSrc } from '../utils/backpackItems';
import { equipName } from '../utils/equipText';
import { forgeAsset, materialAsset } from '../utils/imageAssets';
import { craftGroup, craftPool, poolCost, poolMaterials, poolRubies, RANDOM_CRAFT_SLOTS, RANDOM_CRAFT_RARITIES } from '../utils/craftPool';
import { applyForgeDiscount, forgeDiscount } from '../utils/forgeDiscount';
import { makeRequestId } from '../utils/api';

const LUCK_STONE_ID = 'steady_hand_stone';
import EquipSprite from './EquipSprite';
import ResourceIcon from './ResourceIcon';
import EquipItemDetail from './EquipCraftReveal';
import './ForgeAltar.css';

// Требуемый уровень ЗДАНИЯ КУЗНИЦЫ по редкости — зеркало backend
// CRAFT_RARITY_FORGE_LVL. Легендарка с 15 (02.09) — максимальная редкость
// в игре; мифического яруса снаряжения нет, из гейтов убран.
const FORGE_RARITY_LEVEL = { common: 1, uncommon: 3, rare: 5, epic: 7, legendary: 15 };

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
  bloodRubies = 0,
  ownedIds = [],
  kuznitsaLevel = 1,
  weeklyLegendaryFree = false,
  craftChances = null,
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
  // requestId текущей попытки ковки — переживает потерянный ответ (см. craft()).
  const attemptReqId = useRef(null);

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
  // Кровавые рубины (2.0.23): нужны каждому рецепту. Живут отдельным полем
  // профиля, а не в resources, — поэтому и остаток берём отдельным пропом.
  // Скидка кузницы действует и на рубины (сервер списывает со скидкой) —
  // иначе витрина показывала цену выше реального списания.
  const needRubies = useMemo(
    () => Math.round(poolRubies(pool) * (1 - forgeDiscount(kuznitsaLevel))),
    [pool, kuznitsaLevel],
  );
  const haveRubies = Math.floor(Number(bloodRubies) || 0);

  const forgeNeed = FORGE_RARITY_LEVEL[rarity] || 1;
  const forgeLocked = (kuznitsaLevel || 1) < forgeNeed;
  const poolEmpty = pool.length === 0;
  const affordable = !Object.entries(cost).some(([res, need]) => (resources?.[res] || 0) < need)
    && !Object.entries(needMaterials).some(([mat, need]) => (materials?.[mat] || 0) < need)
    && haveRubies >= needRubies;
  const canCraft = !busy && !forgeLocked && !poolEmpty && affordable;

  function flash(text) {
    setMsg(text);
    const id = setTimeout(() => setMsg(''), 2600);
    timers.current.push(id);
  }

  // Камень верной руки: +10% к шансу, сгорает при любом исходе.
  const stoneCount = Number(materials?.steady_hand_stone || 0);
  const [useStone, setUseStone] = useState(false);
  // Окно выбора камня открывается ПЕРЕД ковкой (2.0.22, постановка владельца):
  // решение о камне принимается осознанно, а не галочкой, про которую забыли.
  const [stonePick, setStonePick] = useState(false);
  // Карточка неудачной ковки: шанс и что именно сгорело (не 2.6-секундная
  // подсказка — игрок обязан понять исход явно).
  const [failInfo, setFailInfo] = useState(null);
  // Шанс ковки — ГОТОВЫМИ числами с сервера (publicState.craftChances): база по
  // редкости, бонус кузницы с 16 уровня и камень верной руки. Здесь жила копия
  // серверной таблицы с «+10» числом — бонус кузницы в ней не появился бы, и
  // витрина снова показывала бы не тот шанс, по которому идёт бросок.
  const serverChance = craftChances?.[rarity] || null;
  const baseChance = serverChance?.base ?? null;
  const stoneChance = serverChance?.withStone ?? null;
  const pctText = (c) => (c == null ? '—' : `${Math.round(c * 100)}%`);
  // «Мастерская легенд»: первая легендарная ковка недели — гарантия 100%
  // (флаг считает сервер, см. publicState.weeklyLegendaryFree).
  const weeklyFree = rarity === 'legendary' && weeklyLegendaryFree;
  const displayChance = weeklyFree ? 1 : baseChance;

  async function craft(withStone = false) {
    if (!canCraft || typeof onCraftRandom !== 'function') return;
    setBusy(true);
    setSpinIdx(0);
    // Один requestId на ПОПЫТКУ ковки: если ответ потерялся (обрыв сети,
    // 15-секундный abort), повторный клик пойдёт с тем же id, и сервер отдаст
    // сохранённый результат вместо ВТОРОГО списания за тот же крафт.
    if (!attemptReqId.current) attemptReqId.current = makeRequestId();
    const startedAt = Date.now();
    // Барабан крутится, пока идёт запрос; останавливаем не раньше SPIN_MIN_MS,
    // чтобы анимация не мигала на быстром ответе.
    const spin = setInterval(() => setSpinIdx((i) => (i + 1) % Math.max(1, ordered.length)), SPIN_STEP_MS);
    try {
      const data = await onCraftRandom(slot, rarity, withStone, attemptReqId.current);
      // Осмысленный ответ получен — попытка закрыта, следующий клик = новая.
      attemptReqId.current = null;
      const wait = Math.max(0, SPIN_MIN_MS - (Date.now() - startedAt));
      await new Promise((resolve) => { const id = setTimeout(resolve, wait); timers.current.push(id); });
      clearInterval(spin);
      const landed = ordered.findIndex((o) => o.recipe.id === data?.pickedId);
      setSpinIdx(landed >= 0 ? landed : -1);
      const id = setTimeout(() => {
        setSpinIdx(-1);
        // Ковка может не удаться: ресурсы и материалы сгорают, предмета нет.
        // Подсказки на 2.6 секунды мало — игрок не понимал, что случилось и
        // куда делись рубины. Показываем карточку с шансом и списанным.
        if (data?.failed) {
          setFailInfo({
            chance: Math.round((data.chance || 0) * 100),
            rubies: Math.max(0, Math.floor(Number(data.rubiesPaid) || 0)),
            materials: data.materialsPaid || {},
            usedLuckStone: !!data.usedLuckStone,
          });
          return;
        }
        // Повтор requestId после вытеснения replay-кэша: предмет выдан раньше
        // и лежит в рюкзаке — скажем это, а не оставим игрока в тишине.
        if (data?.idempotentReplay) {
          flash(t('forge.craftAlreadyProcessed'));
          return;
        }
        onReveal?.(data?.item);
      }, 420);
      timers.current.push(id);
    } catch (e) {
      clearInterval(spin);
      setSpinIdx(-1);
      // Сервер ОТВЕТИЛ отказом (4xx) — операция не выполнялась, попытка
      // закрыта. А вот при обрыве сети (без status) id сохраняем: следующий
      // клик должен попасть в дедуп, а не во второе списание.
      if (e?.status) attemptReqId.current = null;
      flash(e?.message || t('forge.craftError'));
    } finally {
      setBusy(false);
    }
  }

  const ctaLabel = forgeLocked
    ? `🔒 ${t('forge.needForgeLevel', { level: forgeNeed })}`
    : poolEmpty
      ? t('forge.altarPoolEmpty')
      : affordable
        ? t('forge.altarCraft')
        // Чего именно не хватает — рубинов или материалов (2.0.23). Мягких
        // ресурсов в ковке больше нет, и общая надпись «не хватает ресурсов»
        // отправляла бы игрока копить не то.
        : haveRubies < needRubies
          ? t('forge.notEnoughRubies')
          : t('forge.notEnoughRes');

  return (
    <div className="forge-altar-wrap">
      {failInfo && (
        <div className="fa-stone-modal" role="dialog" aria-modal="true" onClick={() => setFailInfo(null)}>
          <div className="fa-stone-modal__card fa-fail-card" onClick={(e) => e.stopPropagation()}>
            <h3>{t('forge.failTitle')}</h3>
            <p className="fa-stone-modal__hint">{t('forge.failChance', { chance: failInfo.chance })}</p>
            <div className="fa-cost fa-cost--fail">
              {failInfo.rubies > 0 && (
                <span className="fa-cost__item">
                  <ResourceIcon type="bloodRubies" size="xs" />
                  <b>−{fmt(failInfo.rubies)}</b>
                </span>
              )}
              {Object.entries(failInfo.materials).map(([mat, amount]) => (
                <span key={mat} className="fa-cost__item">
                  <img src={`/images/materials/${mat}.webp`} alt="" className="fa-cost__mat" onError={(e) => { e.target.style.display = 'none'; }} />
                  <b>−{fmt(amount)}</b>
                </span>
              ))}
              {failInfo.usedLuckStone && (
                <span className="fa-cost__item">
                  <img src={materialAsset(LUCK_STONE_ID)} alt="" className="fa-cost__mat" />
                  <b>−1</b>
                </span>
              )}
            </div>
            <button type="button" className="fa-stone-opt fa-fail-card__ok" onClick={() => setFailInfo(null)}>
              {t('forge.failOk')}
            </button>
          </div>
        </div>
      )}
      {stonePick && (
        <div className="fa-stone-modal" role="dialog" aria-modal="true">
          <div className="fa-stone-modal__card">
            <h3>{t('forge.stonePickTitle')}</h3>
            <p className="fa-stone-modal__hint">{t('forge.stoneHint')}</p>
            {weeklyFree && (
              <p className="fa-weekly-free">{t('forge.weeklyFree')}</p>
            )}
            <div className="fa-stone-modal__options">
              <button
                type="button"
                className="fa-stone-opt"
                onClick={() => { setUseStone(false); setStonePick(false); craft(false); }}
              >
                <span className="fa-stone-opt__name">{t('forge.stoneNone')}</span>
                <b className="fa-stone-opt__chance">{pctText(displayChance)}</b>
              </button>
              <button
                type="button"
                className={`fa-stone-opt is-stone${stoneCount ? '' : ' is-empty'}`}
                disabled={!stoneCount || weeklyFree}
                title={weeklyFree ? t('forge.weeklyFree') : undefined}
                onClick={() => { setUseStone(true); setStonePick(false); craft(true); }}
              >
                <span className="fa-stone-opt__name">
                  <img className="fa-stone-opt__icon" src={materialAsset(LUCK_STONE_ID)} alt="" />
                  <span>{t('material.name.steady_hand_stone')} · {stoneCount}</span>
                </span>
                <b className="fa-stone-opt__chance">{weeklyFree ? '100%' : pctText(stoneChance)}</b>
              </button>
            </div>
            <button type="button" className="fa-stone-modal__cancel" onClick={() => setStonePick(false)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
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
          {needRubies > 0 && (
            <span className={`fa-cost__item${haveRubies < needRubies ? ' is-low' : ''}`}>
              <ResourceIcon type="bloodRubies" size="xs" />
              <b>{haveRubies}/{needRubies}</b>
            </span>
          )}
          {Object.entries(needMaterials).map(([mat, amount]) => {
            const have = materials?.[mat] || 0;
            return (
              <span key={mat} className={`fa-cost__item${have < amount ? ' is-low' : ''}`}>
                <img src={`/images/materials/${mat}.webp`} alt="" className="fa-cost__mat" onError={(e) => { e.target.style.display = 'none'; }} />
                <b>{have}/{amount}</b>
              </span>
            );
          })}
          {!Object.keys(cost).length && !needRubies && !Object.keys(needMaterials).length
            && <span className="fa-cost__item">—</span>}
        </div>

        <button type="button" className={`fa-craft ${canCraft ? '' : 'is-locked'}`} disabled={!canCraft} onClick={() => setStonePick(true)}>
          {busy ? t('forge.altarForging') : ctaLabel}
        </button>

        {/* Камень верной руки — иконка и остаток (2.0.24, просьба владельца
            «верни картинку камень верной руки»). Пропал в 2.0.22 вместе с
            панелью шанса, которую по его же решению унесли в справку «?»:
            процент убрали правильно, а камень уехал заодно. Возвращаем только
            камень — без процента, чтобы справка осталась единственным местом,
            где написан шанс. Показываем всегда: ноль в запасе — тоже ответ на
            вопрос «а чем поднять шанс». */}
        <div className={`fa-stone-chip${stoneCount ? '' : ' is-empty'}`}>
          <img
            className="fa-stone-chip__icon"
            src={materialAsset(LUCK_STONE_ID)}
            alt=""
            onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
          />
          <span className="fa-stone-chip__name">{t('material.name.steady_hand_stone')}</span>
          <b className="fa-stone-chip__count">×{stoneCount}</b>
        </div>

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

      <p className="fa-hint">{msg || (weeklyFree ? t('forge.weeklyFree') : t('forge.altarHint'))}</p>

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
