import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { materialAsset } from '../utils/imageAssets';
import EquipSprite from './EquipSprite';
import { equipImageSrc } from '../utils/backpackItems';
import { gearOwnerMap, groupByOwner } from '../utils/gearOwners';
import { heroPortraitUrl } from '../data/heroesCatalog';
import { heroDisplayName } from '../utils/heroName';

/**
 * Раздел «Заточка» (2.0.16, переработка по ТЗ владельца).
 *
 * Предмет точится с +1 до +10, каждый уровень даёт +4% к ДВУМ показателям — к
 * каким именно, зависит от слота (оружие точат на урон, броню на живучесть).
 * Проценты считаются от начальных характеристик носителя.
 *
 * Гарантий нет ни на одном уровне: первый шаг 92% (у легендарных 88%), дальше
 * 85%, 70%, 60%, 50% и ниже. ПРОВАЛ СБРАСЫВАЕТ ЗАТОЧКУ В НОЛЬ — об этом
 * предупреждаем прямо у кнопки, чтобы удар не был неожиданным.
 *
 * Смягчить риск можно камнем: «Багровый жребий» добавляет 10% к шансу (потолок
 * 95%), «Печать зарока» удерживает уровень при провале ценой шанса вдесятеро.
 * Камень тратится при любом исходе, вложить можно только один.
 */

/** Иконка закалочного ядра — валюты ковки. Раньше здесь стоял эмодзи 🔥. */
function CoreIcon({ className = 'forging-core-icon' }) {
  return <img src={materialAsset('temper_core')} alt="" className={className} />;
}

const MAX_FORGE_LEVEL = 10;
// Зеркало backend/gear-forging.js. Правки — в оба файла: расхождение означало
// бы, что игрок видит один шанс, а сервер бросает по другому.
const SUCCESS_CHANCE = [0.92, 0.85, 0.70, 0.60, 0.50, 0.42, 0.35, 0.30, 0.25, 0.20];
const RARE_FIRST_STEP_CHANCE = 0.88;
const RARE_TIERS = ['legendary', 'mythic'];
const STONE_CHANCE_CAP = 0.95;
const STAT_LABEL_KEY = {
  atk: 'forge.forging.statAtk',
  int: 'forge.forging.statInt',
  def: 'forge.forging.statDef',
  hp: 'forge.forging.statHp',
};
const STONE_META = {
  crimson_lot: { nameKey: 'forge.forging.stoneLotName', descKey: 'forge.forging.stoneLotDesc' },
  oath_seal: { nameKey: 'forge.forging.stoneSealName', descKey: 'forge.forging.stoneSealDesc' },
};
const STONES = {
  crimson_lot: { id: 'crimson_lot', chanceBonus: 0.10, chanceMult: 1, keepsLevel: false },
  oath_seal: { id: 'oath_seal', chanceBonus: 0, chanceMult: 0.1, keepsLevel: true },
};
/** Какие два показателя растит заточка — по слоту вещи. */
const FORGE_STATS_BY_SLOT = {
  weapon: ['atk', 'int'],
  armor: ['hp', 'def'],
  helm: ['def', 'int'],
  boots: ['hp', 'def'],
  ring: ['def', 'hp'],
};
// Магическая вещь точится наоборот — зеркало backend/gear-forging.js.
const MAGE_SWAP = { atk: 'int', int: 'atk' };
function forgeStatsFor(slot, affinity) {
  const stats = FORGE_STATS_BY_SLOT[String(slot || '').toLowerCase()] || ['atk', 'hp'];
  return String(affinity || '').toLowerCase() === 'mage' ? stats.map((s) => MAGE_SWAP[s] || s) : stats;
}

function baseChance(level, rarity) {
  const idx = Math.min(SUCCESS_CHANCE.length - 1, Math.max(0, level));
  if (idx === 0 && RARE_TIERS.includes(String(rarity || '').toLowerCase())) return RARE_FIRST_STEP_CHANCE;
  return SUCCESS_CHANCE[idx];
}

function chanceWith(level, rarity, stoneId) {
  const base = baseChance(level, rarity);
  const stone = STONES[stoneId];
  if (!stone) return base;
  return Math.min(STONE_CHANCE_CAP, (base + stone.chanceBonus) * stone.chanceMult);
}
const RARITY_MULT = { common: 0.5, uncommon: 0.7, rare: 1, epic: 1.6, legendary: 2.4 };

// Зеркало backend/gear-forging.js: заточка стоит только закалочные ядра.
const FORGE_RARITY_MULT = { common: 1, uncommon: 1, rare: 1, epic: 1.5, legendary: 2, mythic: 2.5 };
function costFor(level, rarity) {
  const cores = Math.max(3, 3 + Math.floor(level / 2));
  return { cores: Math.max(1, Math.round(cores * (FORGE_RARITY_MULT[rarity] || 1))) };
}
// Очки заточки за уровень — по редкости вещи; второй показатель весит вдвое меньше.
const FORGE_POINTS_BY_RARITY = { common: 19, uncommon: 28, rare: 41, epic: 60, legendary: 85, mythic: 110 };
// 2.0.19: здоровье идёт в ОБЩЕЙ шкале — множителя больше нет. Раньше панель
// обещала «+2975 HP» рядом с «+425 к атаке», и сравнить слоты было нельзя.
const FORGE_HP_SCALE = 1;
function forgeGain(rarity, level, stats) {
  const per = FORGE_POINTS_BY_RARITY[String(rarity || '').toLowerCase()] || FORGE_POINTS_BY_RARITY.common;
  return stats.map((stat, i) => {
    const points = Math.round(per * level * (i === 0 ? 1 : 0.5));
    return { stat, value: stat === 'hp' ? points * FORGE_HP_SCALE : points };
  });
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

  // Камень попытки: null — точим без страховки.
  const [stoneId, setStoneId] = useState(null);

  async function forge(item) {
    const id = item.itemUid || item.id || item.outputId;
    setBusyId(id);
    setMsg(null);
    try {
      const data = await api('/api/craft/forge', { userId, itemId: id, stoneId });
      onUserUpdate?.(data.user);
      setMsg({
        ok: data.success,
        text: data.success
          ? t('forge.forging.success', { n: data.level })
          : (data.lostLevels > 0
            ? t('forge.forging.failReset', { pct: Math.round((data.chance || 0) * 100), n: data.lostLevels })
            : t('forge.forging.failKept', { pct: Math.round((data.chance || 0) * 100) })),
      });
      // Камень сгорел — снимаем выбор, чтобы следующая попытка была осознанной.
      setStoneId(null);
    } catch (e) {
      setMsg({ ok: false, text: normalizeAppError(e, t) });
    }
    setBusyId(null);
  }

  // Выбор предмета: сначала витрина «что качать», потом карточка ковки.
  const [pickedId, setPickedId] = useState(null);
  const picked = owned.find((i) => i.itemUid === pickedId) || null;

  /**
   * Наковальня сама приезжает к игроку (2.0.21, замечание владельца: «при
   * нажатии на вещь надо идти вниз для ковки — это неудобно»).
   *
   * Витрина занимает экран целиком, поэтому карточка ковки открывалась ниже
   * сгиба: игрок жал по вещи и оставался смотреть на тот же список, не понимая,
   * произошло ли что-нибудь. Пролистывать приходилось руками каждый раз.
   */
  const anvilRef = useRef(null);
  useEffect(() => {
    const el = anvilRef.current;
    // Проверка не формальная: в старых webview Telegram scrollIntoView может
    // отсутствовать, и падение здесь уронило бы весь раздел.
    if (!pickedId || typeof el?.scrollIntoView !== 'function') return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [pickedId]);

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
                    ? t('forge.owner.wornBy', { name: heroDisplayName(t, group.hero) })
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
                        {/* 2.0.21 (заказ владельца: «не понятно, на кого они
                            одеты — надо изображения героев в углу каждого
                            шмота»). Имя носителя было только текстом и только в
                            режиме «Все»: в списке из десятка вещей игрок не
                            понимал, какая на ком. Лицо опознаётся мгновенно,
                            подпись — нет. Пустой угол = вещь лежит в рюкзаке. */}
                        {owner && (
                          <img
                            className="forging-pick__owner-face"
                            src={heroPortraitUrl(owner.templateId)}
                            alt=""
                            aria-hidden
                            loading="lazy"
                          />
                        )}
                      </span>
                      <span className="forging-pick__name">{item.name}</span>
                      {/* В режиме «Все» заголовков групп нет, а «надет или лежит» —
                          первое, что нужно знать перед ковкой. Внутри групп имя
                          не повторяем: оно уже стоит заголовком. */}
                      {!byHero && owner && <span className="forging-pick__owner">{heroDisplayName(t, owner)}</span>}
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
        const chance = chanceWith(lvl, item.rarity, stoneId);
        const stats = forgeStatsFor(item.slot, equipmentRolls?.[id]?.affinity || item.affinity);
        const stoneCounts = {
          crimson_lot: Number(materials?.crimson_lot || 0),
          oath_seal: Number(materials?.oath_seal || 0),
        };
        const enough = cores >= cost.cores;
        return (
          <div className={`forge-anvil rarity-${item.rarity}`} ref={anvilRef}>
            {/* Верх: предмет в центре, камень справа — как в референсе. */}
            <div className="forge-anvil__stage">
              <div className="forge-anvil__slot forge-anvil__slot--item">
                <EquipSprite src={equipImageSrc(item)} alt="" variant="cell" />
                {lvl > 0 && <span className="forge-anvil__lvlbadge">+{lvl}</span>}
                <span className="forge-anvil__slotcap">{item.name}</span>
              </div>
              <div className={`forge-anvil__slot forge-anvil__slot--stone${stoneId ? ' is-filled' : ''}`}>
                {stoneId ? (
                  <img src={materialAsset(stoneId)} alt="" className="forge-anvil__stoneimg" />
                ) : (
                  <span className="forge-anvil__plus" aria-hidden>＋</span>
                )}
                <span className="forge-anvil__slotcap">
                  {stoneId ? t(STONE_META[stoneId].nameKey) : t('forge.forging.stoneSlot')}
                </span>
              </div>
            </div>

            {maxed ? (
              <p className="forging-row__maxed">{t('forge.forging.maxed')}</p>
            ) : (
              <>
                {/* Два числа, ради которых сюда и заходят. */}
                <div className="forge-anvil__facts">
                  <div className="forge-anvil__fact">
                    <span className="forge-anvil__factlabel">{t('forge.forging.levelNow')}</span>
                    <b className="forge-anvil__factvalue">+{lvl} → +{lvl + 1}</b>
                  </div>
                  <div className="forge-anvil__fact">
                    <span className="forge-anvil__factlabel">{t('forge.forging.chanceLabel')}</span>
                    <b className={`forge-anvil__factvalue forge-anvil__factvalue--chance${chance >= 0.7 ? ' is-good' : (chance >= 0.4 ? ' is-mid' : ' is-low')}`}>
                      {Math.round(chance * 100)}%
                    </b>
                  </div>
                </div>

                {/* Плоские значения: показываем, что есть сейчас и что станет
                    после удачной попытки — по каждому показателю отдельно. */}
                <div className="forge-anvil__gains">
                  {forgeGain(item.rarity, lvl + 1, stats).map((next, i) => {
                    const now = forgeGain(item.rarity, lvl, stats)[i];
                    return (
                      <span key={next.stat} className="forge-gain">
                        <span className="forge-gain__label">{t(STAT_LABEL_KEY[next.stat])}</span>
                        <b className="forge-gain__now">+{now.value}</b>
                        <span className="forge-gain__arrow">→</span>
                        <b className="forge-gain__next">+{next.value}</b>
                      </span>
                    );
                  })}
                </div>

                {/* Камень вкладывается по одному и сгорает при любом исходе. */}
                <div className="forge-anvil__stones">
                  <button
                    type="button"
                    className={`forge-stone${stoneId === null ? ' is-on' : ''}`}
                    onClick={() => setStoneId(null)}
                  >
                    {t('forge.forging.noStone')}
                  </button>
                  {Object.keys(STONES).map((sid) => (
                    <button
                      key={sid}
                      type="button"
                      className={`forge-stone${stoneId === sid ? ' is-on' : ''}`}
                      disabled={stoneCounts[sid] < 1}
                      onClick={() => setStoneId(stoneId === sid ? null : sid)}
                      title={t(STONE_META[sid].descKey)}
                    >
                      <img src={materialAsset(sid)} alt="" className="forge-stone__icon" />
                      <span className="forge-stone__name">{t(STONE_META[sid].nameKey)}</span>
                      <b className="forge-stone__count">{stoneCounts[sid]}</b>
                    </button>
                  ))}
                </div>

                <p className="forge-anvil__warn">
                  {stoneId === 'oath_seal'
                    ? t('forge.forging.warnSealed')
                    : (lvl > 0 ? t('forge.forging.warnReset', { n: lvl }) : t('forge.forging.warnFirst'))}
                </p>

                <div className="forge-anvil__cost">
                  <span className="forge-anvil__costcell"><CoreIcon className="forging-core-icon forging-core-icon--xs" />{cost.cores}</span>
                </div>

                <button
                  type="button"
                  className="btn btn-gold forge-anvil__go"
                  disabled={!enough || busyId === id}
                  onClick={() => forge(item)}
                >
                  {busyId === id ? '…' : t('forge.forging.action', { n: lvl + 1 })}
                </button>
              </>
            )}
          </div>
        );
      })()}
    </div>
  );
}
