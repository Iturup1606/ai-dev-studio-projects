import React, { useEffect, useState } from 'react';
import { uiAsset, materialAsset } from '../utils/imageAssets';
import { useI18n } from '../i18n';
import { CRAFT_MATERIALS, MATERIAL_RARITY_META, BOSS_CHEST_IDS, CHEST_META } from '../utils/backpackItems';
import { CHEST_REWARD_META, fmt, CHEST_TAB_TYPES } from '../app/gameUiShared';
import ResourceIcon from '../components/ResourceIcon';
import { InfoTip } from '../components/InfoTooltip';
import { api } from '../utils/api.js';
import TabTitleRow from '../components/TabTitleRow';
import { TAB_ICONS } from '../constants/tabIcons';

const CHEST_ICON_PATHS = {
  wood: uiAsset('/images/ui/chest/chest-wood.png'),
  iron: uiAsset('/images/ui/chest/chest-iron.png'),
  gold: uiAsset('/images/ui/chest/chest-gold.png'),
  woodOpen: uiAsset('/images/ui/chest/chest-wood-open.png'),
  ironOpen: uiAsset('/images/ui/chest/chest-iron-open.png'),
  goldOpen: uiAsset('/images/ui/chest/chest-gold-open.png'),
  boss_common_chest: uiAsset('/images/ui/chest/boss_common_chest.webp'),
  boss_rare_chest: uiAsset('/images/ui/chest/boss_rare_chest.webp'),
  boss_epic_chest: uiAsset('/images/ui/chest/boss_epic_chest.webp'),
};

// Боссовые сундуки, для которых показываем подсказку "почему серый" — только
// там, где реально решает вероятность (BOSS_DROP_RATES в backend/craft-config.js),
// а не отсутствие условия. Ключ ищем в chest.bossHint.<id> (i18n).
const BOSS_CHEST_HINT_IDS = new Set(['boss_rare_chest']);

// ── modals/ChestRewardModal.jsx ──
function BossChestOpenModal({ result, onClose }) {
  const { t } = useI18n();
  const drops = result?.drops || [];
  return (
    <div className="sheet-overlay sheet-overlay--chest sheet-overlay--boss-chest" onClick={onClose}>
      <div className="sheet chest-reward-sheet boss-chest-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="chest-reward-burst boss-chest-burst" aria-hidden>
          <span className="boss-chest-burst__glow" />
          <span className="boss-chest-burst__flash" />
          <span className="boss-chest-burst__icon">🎁</span>
        </div>
        <h3 className="chest-reward-title">{t('chest.opened')}</h3>
        <p className="boss-chest-subtitle">{result?.chestNameKey ? t(result.chestNameKey) : result?.chestName}</p>
        <div className="boss-chest-drops">
          {drops.map((d, i) => {
            const meta = CRAFT_MATERIALS[d.materialId] || { name: d.materialId, icon: '🧪', rarity: 'common' };
            const rarityMeta = MATERIAL_RARITY_META[meta.rarity] || MATERIAL_RARITY_META.common;
            return (
              <div
                key={`${d.materialId}-${i}`}
                className={`boss-chest-drop-card boss-chest-drop-card--${meta.rarity}`}
                style={{ '--drop-rarity-color': rarityMeta.color, '--drop-rarity-glow': rarityMeta.glow, '--reveal-delay': `${i * 0.1}s` }}
              >
                <span className="boss-chest-drop-card__icon">
                  <img
                    src={materialAsset(d.materialId)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={(e) => { e.currentTarget.style.display = 'none'; const fb = e.currentTarget.nextElementSibling; if (fb) fb.style.display = ''; }}
                  />
                  <span className="boss-chest-drop-card__emoji" style={{ display: 'none' }}>{meta.icon}</span>
                </span>
                <div className="boss-chest-drop-card__info">
                  <span className="boss-chest-drop-card__name">{meta.nameKey ? t(meta.nameKey) : meta.name}</span>
                  <span className="boss-chest-drop-card__rarity">{rarityMeta.labelKey ? t(rarityMeta.labelKey) : rarityMeta.label}</span>
                </div>
                <b className="boss-chest-drop-card__count">+{d.count}</b>
              </div>
            );
          })}
        </div>
        <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>
          {t('common.claim')}
        </button>
      </div>
    </div>
  );
}

function ChestRewardModal({ result, onClose, chestImg }) {
  const { t } = useI18n();
  const rewards = CHEST_REWARD_META.filter((m) => (result.rewards[m.key] || 0) > 0);
  return (
    <div className="sheet-overlay sheet-overlay--chest" onClick={onClose}>
      <div className="sheet chest-reward-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="chest-reward-burst" aria-hidden>
          {chestImg ? (
            <img src={chestImg} alt="" className="chest-reward-burst__img" />
          ) : (
            '🎁'
          )}
        </div>
        <h3 className="chest-reward-title">
          {result.chestNameKey ? t(result.chestNameKey) : result.chestName}{result.opened > 1 ? ` ×${result.opened}` : ''}
        </h3>
        <div className="chest-reward-list">
          {rewards.map((m, i) => (
            <div key={m.key} className="chest-reward-row" style={{ '--reveal-delay': `${i * 0.12}s` }}>
              <span className="chest-reward-row__icon">
                <ResourceIcon type={m.key} size="md" />
              </span>
              <span className="chest-reward-row__label">{t(`resources.${m.key}`)}</span>
              <b className="chest-reward-row__val">+{fmt(result.rewards[m.key])}</b>
            </div>
          ))}
        </div>
        <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>
          {t('common.claim')}
        </button>
      </div>
    </div>
  );
}



// ============================================================
//  СУНДУК — открытие сундуков, добытых в боях
// ============================================================

function ChestVaultItem({ type, meta, count, busy, isOpening, onOpen, onOpenAll }) {
  const { t } = useI18n();
  const canOpen = count > 0 && !busy;
  return (
    <div className={`chest-vault-item chest-vault-item--${type.id} ${count > 0 ? 'chest-vault-item--ready' : 'chest-vault-item--empty'} ${isOpening ? 'chest-vault-item--opening' : ''}`}>
      <button
        type="button"
        className="chest-vault-item__hit"
        onClick={canOpen && !isOpening ? onOpen : undefined}
        disabled={!canOpen || isOpening}
        aria-label={t('chest.itemAria', { name: (meta.nameKey ? t(meta.nameKey) : meta.name) || type.id, n: count })}
      >
        <span className="chest-vault-item__glow" aria-hidden />
        <span className="chest-vault-item__coins" aria-hidden />
        <span className="chest-vault-item__sprite">
          <img src={type.img} alt="" className="chest-vault-item__img chest-vault-item__img--closed" />
          <img src={type.imgOpen || type.img} alt="" className="chest-vault-item__img chest-vault-item__img--open" />
          <span className="chest-vault-item__sparkles" aria-hidden />
        </span>
        {count > 0 && <span className="chest-vault-item__count">×{count}</span>}
      </button>
      <p className="chest-vault-item__name">
        {(meta.nameKey ? t(meta.nameKey) : meta.name) || type.id}
        <InfoTip helpId={`chest.${type.id}`} title={(meta.nameKey ? t(meta.nameKey) : meta.name) || type.id} />
      </p>
      <p className="chest-vault-item__desc">{t(`chest.desc.${type.id}`)}</p>
      {count > 1 && (
        <button
          type="button"
          className="chest-vault-item__open-all"
          disabled={busy || isOpening}
          onClick={onOpenAll}
        >
          {t('chest.openX', { n: count })}
        </button>
      )}
    </div>
  );
}

function BossChestVaultItem({ id, meta, rarityMeta, count, busy, isOpening, onOpen, onOpenAll }) {
  const { t } = useI18n();
  const canOpen = count > 0 && !busy;
  return (
    <div
      className={`chest-vault-item chest-vault-item--boss chest-vault-item--boss-${meta.rarity || 'common'} ${count > 0 ? 'chest-vault-item--ready' : 'chest-vault-item--empty'} ${isOpening ? 'chest-vault-item--opening' : ''}`}
      style={{ '--chest-rarity-color': rarityMeta?.color, '--chest-rarity-glow': rarityMeta?.glow }}
    >
      <button
        type="button"
        className="chest-vault-item__hit"
        onClick={canOpen && !isOpening ? onOpen : undefined}
        disabled={!canOpen || isOpening}
        aria-label={t('chest.itemAria', { name: (meta.nameKey ? t(meta.nameKey) : meta.name) || id, n: count })}
      >
        <span className="chest-vault-item__glow" aria-hidden />
        <span className="chest-vault-item__coins" aria-hidden />
        <span className="chest-vault-item__sprite">
          <img src={meta.img} alt="" className="chest-vault-item__img chest-vault-item__img--closed" />
          <img src={meta.imgOpen || meta.img} alt="" className="chest-vault-item__img chest-vault-item__img--open" />
          <span className="chest-vault-item__sparkles" aria-hidden />
        </span>
        {count > 0 && <span className="chest-vault-item__count">×{count}</span>}
      </button>
      <p className="chest-vault-item__name">{(meta.nameKey ? t(meta.nameKey) : meta.name) || id}</p>
      <p className="chest-vault-item__desc">{t(`chest.bossDesc.${id}`)}</p>
      {/* Почему сундук серый — только там, где решает шанс, а не отсутствие
          условия (сейчас только boss_rare_chest, см. chest.bossHint в i18n). */}
      {BOSS_CHEST_HINT_IDS.has(id) && (
        <p className="chest-vault-item__desc chest-vault-item__hint">{t(`chest.bossHint.${id}`)}</p>
      )}
      {count > 1 && (
        <button
          type="button"
          className="chest-vault-item__open-all"
          disabled={busy || isOpening}
          onClick={onOpenAll}
        >
          {t('chest.openX', { n: count })}
        </button>
      )}
    </div>
  );
}

/**
 * Герой-блок (1.9.72): один сундук крупно вместо шести равных плиток.
 *
 * Разбор экрана (docs/chests-screen-redesign.md): шесть одинаковых карточек не
 * давали взгляду точки входа, содержимое было спрятано в подсказке «i», а
 * пустое состояние занимало весь экран. Теперь наверху — ЛУЧШИЙ из имеющихся
 * сундуков с составом и главной кнопкой; если сундуков нет вовсе, тот же блок
 * говорит, где взять первый.
 */
function HeroChest({
  chest, lootKeys, busy, isOpening, onOpen, onOpenAll, t,
}) {
  if (!chest) {
    return (
      <div className="chest-hero chest-hero--empty">
        <div className="chest-hero__info">
          <h3 className="chest-hero__name">{t('chest.heroEmptyTitle')}</h3>
          <p className="chest-hero__desc">{t('chest.heroEmptyText')}</p>
        </div>
      </div>
    );
  }
  const { id, meta, count, img } = chest;
  const name = (meta.nameKey ? t(meta.nameKey) : meta.name) || id;
  return (
    <div className={`chest-hero${isOpening ? ' chest-hero--opening' : ''}`}>
      <button
        type="button"
        className="chest-hero__art"
        onClick={busy || isOpening ? undefined : onOpen}
        disabled={busy || isOpening}
        aria-label={t('chest.itemAria', { name, n: count })}
      >
        <span className="chest-hero__glow" aria-hidden />
        <img src={img} alt="" className="chest-hero__img" />
      </button>
      <div className="chest-hero__info">
        <p className="chest-hero__kicker">{t('chest.best')}</p>
        <h3 className="chest-hero__name">
          {name}
          <span className="chest-hero__count">×{count}</span>
        </h3>
        {/* Состав приходит с сервера (/api/chest/config) — на клиенте он не
            сочиняется: карт призыва в сундуках нет с 1.5.8. */}
        {lootKeys.length > 0 && (
          <div className="chest-hero__loot">
            {lootKeys.map((key) => (
              <span key={key} className="chest-hero__loot-chip">{t(`chest.loot.${key}`)}</span>
            ))}
          </div>
        )}
        <button
          type="button"
          className="btn btn-gold chest-hero__cta"
          onClick={onOpen}
          disabled={busy || isOpening}
        >
          {t('chest.open')}
        </button>
        {count > 1 && (
          <button
            type="button"
            className="chest-hero__cta-all"
            onClick={onOpenAll}
            disabled={busy || isOpening}
          >
            {t('chest.openAll', { n: count })}
          </button>
        )}
      </div>
    </div>
  );
}

/** Порядок «кто круче» — по нему выбирается сундук для герой-блока. */
const CHEST_PRIORITY = ['boss_epic_chest', 'gold', 'boss_rare_chest', 'iron', 'boss_common_chest', 'wood'];

export default function ChestTab({ backpackItems, userId, onUserUpdate, onError }) {
  const { t } = useI18n();
  const [openResult, setOpenResult] = useState(null);
  const [openedChestImg, setOpenedChestImg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [openingId, setOpeningId] = useState(null);
  const [bossResult, setBossResult] = useState(null);
  const [openingBossId, setOpeningBossId] = useState(null);
  const [chestConfig, setChestConfig] = useState(null);

  useEffect(() => {
    let ignore = false;
    api('/api/chest/config', null, { method: 'GET' })
      .then((d) => { if (!ignore) setChestConfig(d); })
      .catch(() => { /* состав не показываем — экран работает и без него */ });
    return () => { ignore = true; };
  }, []);

  const counts = {};
  for (const t of CHEST_TAB_TYPES) counts[t.id] = backpackItems?.[`chest:${t.id}`] || 0;
  const bossCounts = {};
  for (const id of BOSS_CHEST_IDS) bossCounts[id] = backpackItems?.[`chest:${id}`] || 0;
  const totalChests = Object.values(counts).reduce((s, v) => s + v, 0)
    + Object.values(bossCounts).reduce((s, v) => s + v, 0);

  // Лучший из имеющихся — по порядку CHEST_PRIORITY. Пусто → блок покажет,
  // где взять первый сундук.
  const heroChest = (() => {
    for (const id of CHEST_PRIORITY) {
      const classic = CHEST_TAB_TYPES.find((c) => c.id === id);
      if (classic && counts[id] > 0) {
        return { id, meta: CHEST_META[id] || {}, count: counts[id], img: classic.img, imgOpen: classic.imgOpen, isBoss: false };
      }
      if (!classic && bossCounts[id] > 0) {
        const meta = CHEST_META[id] || {};
        return { id, meta, count: bossCounts[id], img: meta.img, imgOpen: meta.imgOpen, isBoss: true };
      }
    }
    return null;
  })();
  const heroLoot = (() => {
    if (!heroChest || !chestConfig) return [];
    if (heroChest.isBoss) return chestConfig.bossLoot?.[heroChest.id] ? ['materials'] : [];
    return chestConfig.loot?.[heroChest.id] || [];
  })();

  async function openChest(chestId, count, chestImg) {
    if (busy) return;
    setOpeningId(chestId);
    setBusy(true);
    await new Promise((r) => setTimeout(r, 720));
    try {
      const data = await api('/api/chest/open', { userId, chestId, count });
      onUserUpdate(data.user);
      setOpenedChestImg(chestImg || CHEST_ICON_PATHS[chestId] || null);
      setOpenResult(data);
    } catch (e) { onError(e); }
    setOpeningId(null);
    setBusy(false);
  }

  // 1.9.70: сундуки босса тоже открываются пачкой — клиент шлёт количество.
  // 2.0.28: до этой версии СЕРВЕР его игнорировал и вскрывал ровно один, так
  // что «открыть все» открывало один. Чинилась серверная ветка /api/chest/open;
  // здесь правок не потребовалось, кроме этого комментария — он врал про «до 10
  // за раз», предел на самом деле CHEST_OPEN_MAX.
  async function openBossChest(chestId, count = 1) {
    if (busy || openingBossId) return;
    setOpeningBossId(chestId);
    await new Promise((r) => setTimeout(r, 680));
    try {
      const data = await api('/api/chest/open', { userId, chestId, count });
      onUserUpdate(data.user);
      setBossResult(data);
    } catch (e) { onError(e); }
    setOpeningBossId(null);
  }

  return (
    <div className="tab-content chest-tab">
      <div className="chest-vault-screen">
        <header className="chest-vault-screen__head">
          <TabTitleRow titleImg={TAB_ICONS.shop} title={t('chest.title')} helpId="tabs.chest" />
          <p className="chest-vault-screen__total">
            {totalChests > 0 ? t('chest.count', { n: totalChests }) : t('chest.emptyHint')}
          </p>
        </header>

        <HeroChest
          chest={heroChest}
          lootKeys={heroLoot}
          busy={busy}
          isOpening={openingId === heroChest?.id || openingBossId === heroChest?.id}
          onOpen={() => heroChest && (heroChest.isBoss
            ? openBossChest(heroChest.id, 1)
            : openChest(heroChest.id, 1, heroChest.imgOpen || heroChest.img))}
          onOpenAll={() => heroChest && (heroChest.isBoss
            ? openBossChest(heroChest.id, heroChest.count)
            : openChest(heroChest.id, heroChest.count, heroChest.imgOpen || heroChest.img))}
          t={t}
        />

        <h3 className="chest-vault-screen__section-title">{t('chest.regularTitle')}</h3>
        <div className="chest-vault-screen__stage">
          {CHEST_TAB_TYPES.map((t) => {
            const meta = CHEST_META[t.id] || {};
            const count = counts[t.id];
            return (
              <ChestVaultItem
                key={t.id}
                type={t}
                meta={meta}
                count={count}
                busy={busy}
                isOpening={openingId === t.id}
                onOpen={() => openChest(t.id, 1, t.imgOpen || t.img)}
                onOpenAll={() => openChest(t.id, count, t.imgOpen || t.img)}
              />
            );
          })}
        </div>

        <h3 className="chest-vault-screen__section-title">👑 {t('chest.bossTitle')}</h3>
        <div className="chest-vault-screen__stage chest-vault-screen__stage--boss">
          {BOSS_CHEST_IDS.map((chestId) => {
            const meta = CHEST_META[chestId] || { name: chestId, icon: '🎁' };
            const rarityMeta = MATERIAL_RARITY_META[meta.rarity] || MATERIAL_RARITY_META.common;
            return (
              <BossChestVaultItem
                key={chestId}
                id={chestId}
                meta={meta}
                rarityMeta={rarityMeta}
                count={bossCounts[chestId]}
                busy={busy}
                isOpening={openingBossId === chestId}
                onOpen={() => openBossChest(chestId, 1)}
                onOpenAll={() => openBossChest(chestId, bossCounts[chestId])}
              />
            );
          })}
        </div>

        {/* Строка «где взять» постоянная: раньше она появлялась только когда
            сундуков ноль — то есть ровно тогда, когда уже поздно. */}
        <div className="chest-where">
          <p className="chest-where__title">{t('chest.whereTitle')}</p>
          <p className="chest-where__list">{t('chest.whereList')}</p>
        </div>
      </div>

      {openResult && (
        <ChestRewardModal
          result={openResult}
          chestImg={openedChestImg}
          onClose={() => { setOpenResult(null); setOpenedChestImg(null); }}
        />
      )}
      {bossResult && (
        <BossChestOpenModal
          result={bossResult}
          onClose={() => setBossResult(null)}
        />
      )}
    </div>
  );
}
