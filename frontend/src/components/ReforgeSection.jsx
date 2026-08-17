import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { materialAsset, forgeAsset } from '../utils/imageAssets';
import EquipSprite from './EquipSprite';
import { equipImageSrc, EQUIP_STAT_LABELS } from '../utils/backpackItems';
import { gearOwnerMap, sortByOwner } from '../utils/gearOwners';
import { heroPortraitUrl } from '../data/heroesCatalog';

/**
 * Раздел «Перековка» (1.9.71).
 *
 * Ковка усиливает то, что выпало; перековка меняет САМИ характеристики. Первая
 * характеристика предмета не трогается никогда — она задаёт лицо вещи. До двух
 * остальных можно закрепить, и каждый замок резко дороже.
 *
 * Все числа — цены, редкости, шанс дополнительного слота — приходят с сервера
 * (craftConfig.gearReforge). Своих формул у экрана нет: зеркала уже не раз
 * приводили к тому, что интерфейс показывал одно, а сервер делал другое.
 */

function RuneIcon({ id, className = 'reforge-rune-icon' }) {
  return (
    <img
      src={materialAsset(id)}
      alt=""
      className={className}
      onError={(e) => {
        e.target.style.display = 'none';
        if (e.target.nextSibling) e.target.nextSibling.style.display = 'inline';
      }}
    />
  );
}

/** Одна характеристика предмета: значение, качество ролла, замок. */
function PropRow({
  prop, index, locked, lockable, onToggle, t,
}) {
  const label = EQUIP_STAT_LABELS[prop.key] || prop.label || prop.key;
  const fixed = index === 0;
  return (
    <div
      className={`reforge-prop quality-${prop.quality || 'mid'}${prop.bonusSlot ? ' is-bonus' : ''}${locked ? ' is-locked' : ''}`}
    >
      <span className="reforge-prop__label">{label}</span>
      <b className="reforge-prop__value">{prop.display || `+${prop.value}${prop.isPercent ? '%' : ''}`}</b>
      {prop.min != null && (
        <span className="reforge-prop__range">{prop.min}–{prop.max}</span>
      )}
      {fixed ? (
        <span className="reforge-prop__fixed">{t('forge.reforge.fixed')}</span>
      ) : (
        // Замок открыт, пока характеристика НЕ закреплена, и закрывается по
        // нажатию. Одной эмодзи мало: 🔓 и 🔒 на телефоне почти неотличимы,
        // поэтому рядом идёт подпись, а закреплённая строка ещё и подсвечена.
        <button
          type="button"
          className={`reforge-prop__lock${locked ? ' is-on' : ''}`}
          onClick={() => onToggle(index)}
          disabled={!locked && !lockable}
          aria-pressed={locked}
          title={locked ? t('forge.reforge.lockOn') : t('forge.reforge.lockOff')}
        >
          <span className="reforge-prop__lock-icon" aria-hidden="true">{locked ? '🔒' : '🔓'}</span>
          <span className="reforge-prop__lock-text">
            {locked ? t('forge.reforge.lockOn') : t('forge.reforge.lockOff')}
          </span>
        </button>
      )}
    </div>
  );
}

export default function ReforgeSection({
  userId, ownedIds, recipes, equipmentRolls, materials, craftConfig, onUserUpdate, heroes = [],
}) {
  const { t } = useI18n();
  const [pickedId, setPickedId] = useState(null);
  const [locks, setLocks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [outcome, setOutcome] = useState(null);

  const cfg = craftConfig?.gearReforge || null;
  const material = cfg?.material || 'reforge_rune';
  const runes = Number(materials?.[material] || 0);
  const maxLocks = cfg?.maxLocks ?? 2;
  const rarities = cfg?.rarities || ['epic', 'legendary', 'mythic'];

  // Перековываются только высокие редкости — остальное показывать незачем.
  const items = useMemo(() => (ownedIds || []).map((itemUid) => {
    const roll = equipmentRolls?.[itemUid];
    const recipeId = roll?.recipeId || itemUid;
    const recipe = (recipes || []).find((r) => (r.id || r.outputId) === recipeId);
    if (!recipe || !rarities.includes(recipe.rarity)) return null;
    return { itemUid, recipe, roll };
  }).filter(Boolean), [ownedIds, recipes, equipmentRolls, rarities]);

  // Кто носит предмет (2.0.5): в перековке список ещё короче, чем в ковке, но
  // вопрос тот же — «это меч, который сейчас на бойце, или запасной».
  const owners = useMemo(() => gearOwnerMap(heroes), [heroes]);
  const sortedItems = useMemo(() => sortByOwner(items, heroes), [items, heroes]);

  const picked = items.find((i) => i.itemUid === pickedId) || null;
  // Карточка перековки сама приезжает к игроку — витрина занимает экран, и
  // выбранная вещь открывалась ниже сгиба (см. тот же приём в ковке).
  const cardRef = useRef(null);
  useEffect(() => {
    const el = cardRef.current;
    // Проверка не формальная: в старых webview Telegram scrollIntoView может
    // отсутствовать, и падение здесь уронило бы весь раздел.
    if (!pickedId || typeof el?.scrollIntoView !== 'function') return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [pickedId]);
  const props = picked?.roll?.props || [];
  // Мощь показываем актуальную (после перековки список уже пересобран), а
  // дельту — из сохранённого исхода.
  const currentPower = Number(picked?.roll?.power) || 0;
  const powerDelta = outcome ? (outcome.powerAfter - outcome.powerBefore) : 0;
  const cost = cfg?.costByLocks?.[Math.min(locks.length, maxLocks)] ?? null;
  // Закрепить всё нельзя: перекатывать должно остаться хотя бы одно свойство.
  const lockable = locks.length < Math.min(maxLocks, Math.max(0, props.length - 2));
  const enough = cost != null && runes >= cost;

  function pick(itemUid) {
    setPickedId(itemUid === pickedId ? null : itemUid);
    setLocks([]);
    setMsg(null);
    setOutcome(null);
  }

  function toggleLock(index) {
    setLocks((prev) => {
      if (prev.includes(index)) return prev.filter((i) => i !== index);
      if (prev.length >= maxLocks) return prev;
      return [...prev, index];
    });
  }

  async function reforge() {
    if (!picked || busy || !enough) return;
    setBusy(true);
    setMsg(null);
    try {
      const data = await api('/api/gear/reforge', { userId, itemId: picked.itemUid, locks });
      onUserUpdate?.(data.user);
      setOutcome({
        before: data.before || [],
        after: data.roll?.props || [],
        bonus: data.bonusSlotAdded,
        // Мощь до и после — запоминаем здесь: после onUserUpdate список
        // пересобирается из свежих роллов, и «до» взять уже неоткуда.
        powerBefore: Number(picked.roll?.power) || 0,
        powerAfter: Number(data.roll?.power) || 0,
      });
      setMsg({
        ok: true,
        text: data.bonusSlotAdded
          ? t('forge.reforge.bonusSlot')
          : t('forge.reforge.done'),
      });
    } catch (e) {
      setMsg({ ok: false, text: normalizeAppError(e, t) });
    }
    setBusy(false);
  }

  return (
    <div
      className="reforge-section"
      style={{ backgroundImage: `url(${forgeAsset('reforge-bg')})` }}
    >
      <p className="reforge-section__hint">
        {t('forge.reforge.hint')}
        <b className="reforge-section__runes">
          <RuneIcon id={material} />
          <span style={{ display: 'none' }}>⚒️</span> {fmt(runes)}
        </b>
      </p>

      {msg && <p className={`reforge-section__msg${msg.ok ? ' is-ok' : ' is-fail'}`}>{msg.text}</p>}

      {items.length === 0 && <p className="empty-text">{t('forge.reforge.empty')}</p>}

      {items.length > 0 && (
        <div className="reforge-picker">
          {sortedItems.map(({ itemUid, recipe, roll }) => (
            <button
              key={itemUid}
              type="button"
              className={`reforge-pick rarity-${recipe.rarity}${itemUid === pickedId ? ' is-on' : ''}`}
              onClick={() => pick(itemUid)}
            >
              <span className="reforge-pick__art">
                <EquipSprite src={equipImageSrc(recipe)} alt="" variant="cell" />
                {/* Лицо носителя в углу (2.0.21): в списке из десятка вещей
                    подпись именем читается медленно, а перековка меняет
                    характеристики надетой вещи — ошибиться тут дорого.
                    Пустой угол = вещь лежит в рюкзаке. */}
                {owners.get(itemUid) && (
                  <img
                    className="reforge-pick__owner-face"
                    src={heroPortraitUrl(owners.get(itemUid).templateId)}
                    alt=""
                    aria-hidden
                    loading="lazy"
                  />
                )}
              </span>
              <span className="reforge-pick__name">{recipe.name}</span>
              {owners.get(itemUid) && (
                <span className="reforge-pick__owner">{owners.get(itemUid).name}</span>
              )}
              <span className="reforge-pick__power">{fmt(roll?.power || 0)}</span>
            </button>
          ))}
        </div>
      )}

      {items.length > 0 && !picked && (
        <p className="reforge-section__choose">{t('forge.reforge.choose')}</p>
      )}

      {picked && (
        <div className={`reforge-card rarity-${picked.recipe.rarity}`} ref={cardRef}>
          <div className="reforge-card__head">
            <span className="reforge-card__art">
              <EquipSprite src={equipImageSrc(picked.recipe)} alt="" variant="cell" />
            </span>
            <b className="reforge-card__name">{picked.recipe.name}</b>
          </div>

          <div className="reforge-props">
            {props.map((prop, index) => (
              <PropRow
                key={`${prop.key}-${index}`}
                prop={prop}
                index={index}
                locked={locks.includes(index)}
                lockable={lockable}
                onToggle={toggleLock}
                t={t}
              />
            ))}
          </div>

          {outcome && (
            <div className="reforge-outcome">
              {outcome.before.map((before, index) => {
                const after = outcome.after[index];
                if (!after || index === 0) return null;
                const changed = before.key !== after.key || before.value !== after.value;
                if (!changed) return null;
                return (
                  <p key={`d-${index}`} className="reforge-outcome__row">
                    <span>{EQUIP_STAT_LABELS[before.key] || before.key} {before.display}</span>
                    <span className="reforge-outcome__arrow">→</span>
                    <b>{EQUIP_STAT_LABELS[after.key] || after.key} {after.display}</b>
                  </p>
                );
              })}
            </div>
          )}

          {/* Мощь предмета внизу, у самой кнопки (2.0.21, замечание владельца:
              «должно показываться, сколько прибавило шмотке мощи, а то постоянно
              вверх надо смотреть»). Число было только в витрине выбора, наверху
              экрана: игрок перековывал, а чтобы понять, стало лучше или хуже,
              возвращался глазами к списку — и сравнивал по памяти. Дельту
              показываем той же строкой: она и есть ответ на вопрос «стоило ли». */}
          <div className="reforge-card__power">
            <span className="reforge-card__power-label">{t('forge.reforge.power')}</span>
            <b className="reforge-card__power-value">{fmt(currentPower)}</b>
            {outcome && (
              <em className={`reforge-card__power-delta${powerDelta > 0 ? ' is-up' : ''}${powerDelta < 0 ? ' is-down' : ''}`}>
                {powerDelta === 0
                  ? t('forge.reforge.powerSame')
                  : t(powerDelta > 0 ? 'forge.reforge.powerUp' : 'forge.reforge.powerDown', {
                    n: fmt(Math.abs(powerDelta)),
                  })}
              </em>
            )}
          </div>

          <div className="reforge-card__foot">
            <span className="reforge-card__cost">
              <RuneIcon id={material} className="reforge-rune-icon reforge-rune-icon--xs" />
              <span style={{ display: 'none' }}>⚒️</span>
              {cost}
              {locks.length > 0 && (
                <em className="reforge-card__locks">{t('forge.reforge.locksCount', { n: locks.length })}</em>
              )}
            </span>
            <button
              type="button"
              className="btn btn-gold reforge-card__btn"
              disabled={!enough || busy || props.length < 2}
              onClick={reforge}
            >
              {busy ? '…' : t('forge.reforge.action')}
            </button>
          </div>
          {!enough && <p className="reforge-card__warn">{t('forge.reforge.noRunes')}</p>}
          {cfg?.bonusSlotChance > 0 && (
            <p className="reforge-card__chance">
              {t('forge.reforge.bonusChance', { pct: Math.round(cfg.bonusSlotChance * 100) })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
