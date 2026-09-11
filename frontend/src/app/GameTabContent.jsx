import React, { Suspense, useEffect } from 'react';
import { CastleHubScreen, AltarPanel, CastleRoomShell, QueueTimer, CastleUpgradesSection, CastleDisplaySection, InstituteSection } from '../tabs/CastleTab';
import { canShowDailyLogin } from './appConstants';
import { CASTLE_ROOMS } from './gameUiShared';
import { prewarmArenaEngine } from '../components/ArenaBattleView';
import { uiAsset } from '../utils/imageAssets';
import { TAB_ICONS } from '../constants/tabIcons';
import { api } from '../utils/api.js';
import TabLoadingFallback from '../components/TabLoadingFallback';
import TabErrorBoundary from '../components/TabErrorBoundary';
import { lazyTab } from './lazyWithRetry';
import { LazyHeroesTab, LazyBattleTab, LazyExpertiseTab, LazyProfileTab, LazyEventsTab, LazyShopTab, LazyMarketTab, LazyLimitedOfferTab, LazyRatingTab, LazyBattleAnimationView, LazyAllianceTab, LazyWorldBossTab, LazyBossShopTab } from './lazyTabs';
import { territoryBonusMultClient } from '../utils/territory';

// 5-4: второстепенные экраны — отдельными чанками через lazyTab (та же защита
// от битого кэша после деплоя, что и у остальных вкладок). Статическим остаётся
// только дефолтный экран «home» (CastleHubScreen из CastleTab) — он нужен на
// первом же рендере. Side-effect-ов на уровне модулей у этих экранов нет
// (проверено: только константы), ленивая загрузка безопасна.
const LazyForgeTab = lazyTab(() => import('../tabs/ForgeTab'), 'ForgeTab');
const LazyBackpackTab = lazyTab(() => import('../tabs/BackpackTab'), 'BackpackTab');
const LazyTerritoryTab = lazyTab(() => import('../tabs/TerritoryTab'), 'TerritoryTab');
const LazyChestTab = lazyTab(() => import('../tabs/ChestTab'), 'ChestTab');
const LazyBuildersPanel = lazyTab(() => import('../components/BuildersPanel'), 'BuildersPanel');

// Контент-цепочка вкладок GameApp — перенесена как есть.
/**
 * Заглушка вместо снятого экрана-хаба Замка: молча уводит на карту города.
 * Рендерить редирект эффектом, а не во время render — иначе React ругается на
 * обновление состояния чужого компонента.
 */
function RedirectToTown({ onRedirect }) {
  const done = React.useRef(false);
  useEffect(() => {
    if (done.current) return; // колбэк приходит новым на каждый рендер — уводим один раз
    done.current = true;
    onRedirect();
  }, [onRedirect]);
  return null;
}

export default function GameTabContent(props) {
  // Движок боя поднимаем заранее, в простое: его документ и скрипты (внешний
  // telegram-web-app.js, index.html, engine.js, heroes.js ≈ 0.5 МБ) грузились
  // ПОСЛЕ нажатия «В бой» и давали чёрный экран на старте. Прогрев идёт с
  // любого экрана игры — не только из подземелья.
  useEffect(() => { prewarmArenaEngine(); }, []);

  const { activeEquipmentCatalog, activeSquad, activeTab, avatarRevision, battleBossChestDrop, battleChestDrop, battleCombatReport, battleIsNewFloor, battleMeta, battleMode, battleResult, battleReward, battleTeam, battleTeamSnapshot, bumpAvatarRevision, castleSubView, claimExpedition, claimQuest, claimReturningQuest, claimingQuestId, craftConfig, dailyQuests, displayResources, displaySlots, equipBonus, equipmentCatalog, expedition, expeditionTimeLeft, fightBusy, goToCastleUpgrade, handleStatUpgrade, handleBuyBattles, handleCraft, handleCraftRandom, revealCraftedItem, handleDisplayAssign, handleDestroy, handleExpandBackpack, handleFuse, handleGoldSummon, handleBuyGoldCard, handleLevelUp, handleMapBattle, handleMaterialCraft, handlePve, handlePvp, handleSellEquip, handleShopNavigate, handleSkillUp, handleHeroReset, handlePromoFreeReset, handleStarUp, handleSummon, handleTowerFight, handleUseCrafted, lastPulls, localBonus, lord, lordAvatarSrc, lordNick, lossesDisplay, mapBattleMeta, mapBattleResult, mapProgress, mapWorldUnlock, navigate, navigateTo, onboardingStep, opponentName, power, powerBreakdown, progressGoals, pvpOutcome, reportError, resetMapBattle, resetTerritoryBattle, resetTowerResult, returningClaimingId, setActiveTab, setBattleBossChestDrop, setBattleChestDrop, setBattleCombatReport, setBattleIsNewFloor, setBattleMeta, setBattleMode, setBattleResult, setBattleReward, setBattleTeamSnapshot, setCastleSubView, setDisplaySlots, setLastPulls, setLordNick, setPvpOutcome, setShowDaily, setShowMail, setShowSeasonPass, setSoonModal, setTowerFightError, setUser, startExpedition, t, territoryAttack, territoryAttackBusy, territoryBattleMeta, territoryBattleResult, territoryCollect, territoryCollectAll, territoryExpand, territoryRelease, toggleHeroTeam, updateHeroSquads, towerFightError, towerResult, user, userId, winsDisplay } = props;

  let content;
  if (activeTab === 'home') {
    content = (
      <CastleHubScreen
        buildingUpgrades={user.buildingUpgrades}
        onNavigate={navigate}
        onNavigateTo={navigateTo}
        progressGoals={progressGoals}
        onDailyClaimOpen={() => { if (canShowDailyLogin(user)) setShowDaily(true); }}
        onQuestClaim={claimQuest}
        claimingQuestId={claimingQuestId}
        lordLevel={lord.level}
        lordNick={lordNick}
        lord={lord}
        lordAvatarSrc={lordAvatarSrc}
        resources={displayResources}
        income={user.income}
        heroes={user.heroes}
        activeSquad={activeSquad}
        onOpenMail={() => setShowMail(true)}
        mailSummary={user.mail}
        socialSummary={user.social}
        onOpenSeasonPass={() => setShowSeasonPass(true)}
        seasonPass={user.seasonPass}
        user={user}
        userId={userId}
        solana={user.solana}
        onUserUpdate={setUser}
        onLockedNav={setSoonModal}
        power={user.power}
        vip={user.vip}
        vipNotify={canShowDailyLogin(user) && !user.dailyClaimedToday}
        pveTier={user.pveTier || 0}
      />
    );
  } else if (activeTab === 'castle') {
    const constructionDiscount = user.research?.construction ? user.research.construction * 0.05 : 0;
    const castleRoomBg = (key) => CASTLE_ROOMS.find((r) => r.key === key)?.bg || uiAsset('/images/backgrounds/home-hub-bg.png');
    // Здания открываются с карты города, поэтому «назад» ведёт на главную,
    // а не на промежуточный экран замка.
    const backToHub = () => { setCastleSubView(null); setActiveTab('home'); };

    if (castleSubView === 'altar') {
      content = (
        <AltarPanel
          onSummon={handleSummon}
          onGoldSummon={handleGoldSummon}
          onBack={backToHub}
          lastPulls={lastPulls}
          onDismissPulls={() => setLastPulls(null)}
          resources={displayResources}
          summonPity={user.summonPity || 0}
          heroes={user.heroes}
          goldSummonLeft={user.goldSummonLeft}
          goldSummonPity={user.goldSummonPity || 0}
          goldSummonPityMax={user.goldSummonPityMax || 0}
          goldSummonCost={user.goldSummonCost}
          goldCardNextAt={user.goldCardNextAt || 0}
          onBuyGoldCard={handleBuyGoldCard}
        />
      );
    } else if (castleSubView === 'forge') {
      content = (
        <CastleRoomShell
          titleImg={TAB_ICONS.forge}
          title={t('forge.title')}
          bg={castleRoomBg('forge')}
          roomKey="forge"
          onBack={backToHub} onRoom={setCastleSubView} castleLevel={user.castleLevel}
          helpId="tabs.forge"
        >
          <p className="castle-room__hint">{t('castle.forgeHint')}</p>
          <Suspense fallback={<TabLoadingFallback />}>
          <LazyForgeTab
            heroes={user.heroes}
            forgeLevels={user.forgeLevels}
            embedded
            recipes={activeEquipmentCatalog}
            resources={displayResources}
            materials={user.materials}
            craftConfig={craftConfig}
            onCraftRandom={handleCraftRandom}
            onReveal={revealCraftedItem}
            ownedIds={user.equipmentInventory || []}
            equipmentRolls={user.equipmentRolls || {}}
            onMaterialCraft={handleMaterialCraft}
            kuznitsaLevel={user.buildings.kuznitsa.level}
            userId={userId}
            onUserUpdate={setUser}
            lordLevel={lord.level}
            heroDust={user.heroDust || 0}
            bloodRubies={user.bloodRubies || 0}
            craftBuffs={user.craftBuffs || []}
            weeklyLegendaryFree={user.weeklyLegendaryFree || false}
            craftChances={user.craftChances || null}
          />
          </Suspense>
        </CastleRoomShell>
      );
    } else if (castleSubView === 'upgrades') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.upgrades} title={t('castle.roomUpgrades')} bg={castleRoomBg('upgrades')} roomKey="upgrades" onBack={backToHub} onRoom={setCastleSubView} castleLevel={user.castleLevel} helpId="tabs.upgrades">
          <p className="castle-room__hint">{t('castle.upgradesHint')}</p>
          {user.constructionQueue?.type === 'castle' && (
            <QueueTimer finishAt={user.constructionQueue.finishAt} label={t('castle.castleUpgradeLabel')} onSpeedup={async () => {
              try { const data = await api('/api/building/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
            }} resources={displayResources} />
          )}
          <CastleUpgradesSection
            buildings={user.buildings}
            resources={displayResources}
            onUpgrade={async (building) => {
              try { const data = await api('/api/building/upgrade', { userId, building }); setUser(data.user); } catch (e) { reportError(e); }
            }}
            castleLevel={user.castleLevel}
            constructionDiscount={constructionDiscount}
            buildingUpgrades={user.buildingUpgrades}
            castleBonuses={user.castleBonuses}
            constructionQueue={user.constructionQueue}
            constructionQueue2={user.constructionQueue2}
            constructionQueue3={user.constructionQueue3}
            onSpeedupConstruction={async () => {
              try { const data = await api('/api/building/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
            }}
            onGoCastleUpgrade={goToCastleUpgrade}
          />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'builders') {
      // Комната строителей (2.0.9): кто чем занят и как открыть следующего.
      content = (
        <CastleRoomShell
          titleImg={TAB_ICONS.upgrades}
          title={t('builders.title')}
          bg={castleRoomBg('builders')}
          roomKey="builders"
          onBack={backToHub} onRoom={setCastleSubView} castleLevel={user.castleLevel}
        >
          <Suspense fallback={<TabLoadingFallback />}>
          <LazyBuildersPanel
            user={user}
            userId={userId}
            onUserUpdate={setUser}
            resources={displayResources}
            // Стройка ставится с карты города, поэтому кнопка ведёт на главную,
            // а не в комнату улучшений (решение владельца).
            onNavigateBuildings={backToHub}
          />
          </Suspense>
        </CastleRoomShell>
      );
    } else if (castleSubView === 'display') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.display} title={t('castle.roomDisplay')} bg={castleRoomBg('display')} roomKey="display" onBack={backToHub} onRoom={setCastleSubView} castleLevel={user.castleLevel} helpId="tabs.display">
          <CastleDisplaySection heroes={user.heroes} displaySlots={user.displaySlots || {}} onAssign={(slotId, heroUid) => handleDisplayAssign(slotId, heroUid)} castleLevel={user.castleLevel} displayInfo={user.displayInfo} />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'institute') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.institute} title={t('castle.roomInstitute')} bg={castleRoomBg('institute')} roomKey="institute" onBack={backToHub} onRoom={setCastleSubView} castleLevel={user.castleLevel} helpId="tabs.institute">
          <InstituteSection userId={userId} resources={displayResources} onUserUpdate={setUser} researchQueue={user.researchQueue} onSpeedupResearch={async () => {
            try { const data = await api('/api/research/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
          }} onGoCastleUpgrade={goToCastleUpgrade} />
        </CastleRoomShell>
      );
    } else {
      // Старого экрана-хаба Замка в игре больше нет: здания открываются с карты
      // города (решение владельца — «это старая версия, убери»). Один игрок всё
      // же в него попадал через «Домой» из альянса. Теперь любая попытка
      // открыть вкладку замка без комнаты просто возвращает на карту.
      content = <RedirectToTown onRedirect={() => { setCastleSubView(null); setActiveTab('home'); }} />;
    }
  } else if (activeTab === 'backpack') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
      <LazyBackpackTab
        backpackGrid={user.backpackGrid}
        backpackSlots={user.backpackSlots || 40}
        backpackUsed={user.backpackUsed}
        backpackItems={user.backpackItems}
        materials={user.materials}
        heroDust={user.heroDust}
        bloodRubies={user.bloodRubies}
        craftConfig={craftConfig}
        resources={displayResources}
        equipmentCatalog={activeEquipmentCatalog}
        equipmentRolls={user.equipmentRolls}
        // 2.0.20: уровень заточки нужен карточке предмета — она показывает
        // прибавку от заточки отдельной строкой, ниже свойств самой вещи.
        forgeLevels={user.forgeLevels}
        // 1.9.80: герои нужны рюкзаку, чтобы показать владельца предмета —
        // ссылка живёт в hero.gear, отдельного поля у предмета нет.
        heroes={user.heroes}
        userId={userId}
        onUserUpdate={setUser}
        onError={reportError}
        onExpand={handleExpandBackpack}
        onUseCrafted={handleUseCrafted}
        craftBuffs={user.craftBuffs || []}
        onSell={handleSellEquip}
      />
      </Suspense>
    );
  } else if (activeTab === 'heroes') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        {/* onUserUpdate обязателен: слияние ради звезды меняет профиль целиком
            (герой ушёл в жертву, звезда выросла), и без него экран оставался со
            старыми данными — игроку приходилось обновлять страницу руками. */}
        <LazyHeroesTab heroes={user.heroes} onUserUpdate={setUser} onLevelUp={handleLevelUp} onSkillUp={handleSkillUp}
                onStatUpgrade={handleStatUpgrade} onHeroReset={handleHeroReset} onPromoFreeReset={handlePromoFreeReset}
                promos={user.promos}
                heroDust={user.heroDust || 0} onStarUp={handleStarUp}
                backpack={user.backpack} backpackItems={user.backpackItems}
                onFuse={handleFuse} onDestroy={handleDestroy}
                resources={displayResources}
                battleTeam={battleTeam}
                squads={user.squads}
                squadPowers={user.squadPowers}
                onSquadsUpdate={updateHeroSquads}
                research={user.research}
                userId={userId}
                equipmentCatalog={activeEquipmentCatalog}
                equipmentRolls={user.equipmentRolls}
                forgeLevels={user.forgeLevels}
                onUserUpdate={setUser}
                onTeamToggle={toggleHeroTeam} />
      </Suspense>
    );
  } else if (activeTab === 'battle') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
      <LazyBattleTab
        heroes={user.heroes}
        userId={userId}
        myPower={power}
        // 1.9.43: отряд на шахте воевать не может — экран боя должен знать об
        // этом ДО нажатия, иначе игрок упирается в отказ сервера.
        territorySquads={user.territorySquads}
        freeSquads={user.freeSquads}
        pveTier={user.pveTier || 0}
        onPve={handlePve}
        onPvp={handlePvp}
        battleResult={battleResult}
        battleMeta={battleMeta}
        battleChestDrop={battleChestDrop}
        battleBossChestDrop={battleBossChestDrop}
        battleReward={battleReward}
        battleIsNewFloor={battleIsNewFloor}
        pvpOutcome={pvpOutcome}
        battleCombatReport={battleCombatReport}
        battleTeamSnapshot={battleTeamSnapshot}
        opponentName={opponentName}
        onResetResult={(reason) => {
          setBattleResult(null);
          setBattleMeta(null);
          setBattleChestDrop(null);
          setBattleBossChestDrop(null);
          setBattleReward(null);
          setBattleIsNewFloor(false);
          setPvpOutcome(null);
          setBattleCombatReport(null);
          setBattleTeamSnapshot(null);
          /**
           * Подсказка обучения «иди прокачай героя» (2.0.27).
           *
           * Раньше стояло безусловное `if (onboardingStep === 2) navigate('heroes')`,
           * а этот сброс дёргают ТРИ кнопки: «Назад», «Следующий этаж» и «Ещё раз».
           * Пока игрок на 2-м шаге — а снять его можно только прокачкой героя, то
           * есть застрять там легко — любая из них уносила из боя в героев.
           * Жалоба владельца: «при нажатии следующий или назад после боя
           * перекидывает в раздел герои».
           *
           * Теперь подсказка срабатывает только когда игрок САМ уходит с боя
           * (reason === 'back'). «Следующий» и «Ещё раз» означают «хочу драться
           * дальше» — перебивать их нельзя.
           */
          if (reason === 'back' && onboardingStep === 2) navigate('heroes');
        }}
        arenaEnergy={user.arenaEnergy}
        arenaEnergyMax={user.arenaEnergyMax}
        msUntilNextArenaEnergy={user.msUntilNextArenaEnergy}
        pvpLog={user.pvpLog}
        dungeonEnergy={user.dungeonEnergy}
        towerEnergy={user.towerEnergy}
        onBuyBattles={handleBuyBattles}
        battleTeam={battleTeam}
        season={user.season}
        seasonFinale={user.seasonFinale}
        onUserUpdate={setUser}
        mapProgress={mapProgress}
        mapWorldUnlock={mapWorldUnlock}
        squads={user.squads}
        squadPowers={user.squadPowers}
        defenseSquad={user.defenseSquad}
        mapDailyAttempts={user.mapDailyAttempts}
        onMapBattle={handleMapBattle}
        mapBattleResult={mapBattleResult}
        mapBattleMeta={mapBattleMeta}
        onResetMapBattle={resetMapBattle}
        towerFloor={user.towerFloor || 0}
        lordLevel={lord.level}
        onTowerFight={handleTowerFight}
        towerResult={towerResult}
        onResetTowerResult={resetTowerResult}
        towerFightError={towerFightError}
        onClearTowerFightError={() => setTowerFightError(null)}
        battleMode={battleMode}
        onBattleModeChange={setBattleMode}
        onNavigateHeroes={() => navigate('heroes')}
        fightBusy={fightBusy}
      />
      </Suspense>
    );
  } else if (activeTab === 'expertise') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyExpertiseTab
          userId={userId}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'wallet') {
    // 1.9.89: отдельного экрана кошелька больше нет — он вкладка Базара.
    // Старый маршрут оставлен рабочим и ведёт туда же: по нему приходят
    // ссылки из покупок и из прошлых версий клиента.
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyShopTab
          userId={userId}
          resources={user.resources}
          localBonus={localBonus}
          onUserUpdate={setUser}
          vip={user.vip}
          user={user}
          onNavigate={handleShopNavigate}
          initialTab="wallet"
        />
      </Suspense>
    );
  } else if (activeTab === 'profile') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
      <LazyProfileTab
        userId={userId}
        user={user}
        lordNick={lordNick}
        lordLevel={lord.level}
        lord={lord}
        power={power}
        powerBreakdown={powerBreakdown}
        equipBonus={equipBonus}
        resources={displayResources}
        buildings={user.buildings}
        heroes={user.heroes}
        lordAvatarTemplateId={user.lordAvatarTemplateId}
        onNavigateForge={() => setActiveTab('forge')}
        onNavigateHeroes={() => setActiveTab('heroes')}
        onNavigateRating={() => setActiveTab('rating')}
        onNavigateGuild={() => setActiveTab('guild')}
        onNavigateExpertise={() => setActiveTab('expertise')}
        onNavigateShopArea={handleShopNavigate}
        bloodRubies={user.bloodRubies || 0}
        wins={winsDisplay}
        losses={lossesDisplay}
        referralCount={user.referralCount || 0}
        referralJoined={user.referralJoinedCount || 0}
        onLocalReward={(data) => data?.user && setUser(data.user)}
        onUserUpdate={setUser}
        onNickChanged={(name) => { setLordNick(name); try { localStorage.setItem('eradon_nick', name); } catch { /* ignore */ } }}
        onAvatarChanged={bumpAvatarRevision}
        vip={user.vip}
        solana={user.solana}
        ownedCosmetics={user.ownedCosmetics}
        founderBadge={user.founderBadge}
        season={user.season}
        backpackItems={user.backpackItems}
        craftBuffs={user.craftBuffs || []}
        craftConfig={craftConfig}
        onUseCrafted={handleUseCrafted}
      />
      </Suspense>
    );
  } else if (activeTab === 'forge') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
      <LazyForgeTab
        heroes={user.heroes}
        resources={displayResources}
        materials={user.materials}
        craftConfig={craftConfig}
        recipes={activeEquipmentCatalog}
        onCraftRandom={handleCraftRandom}
        onReveal={revealCraftedItem}
        ownedIds={user.equipmentInventory || []}
        equipmentRolls={user.equipmentRolls || {}}
        forgeLevels={user.forgeLevels}
        onMaterialCraft={handleMaterialCraft}
        kuznitsaLevel={user.buildings.kuznitsa.level}
        userId={userId}
        onUserUpdate={setUser}
        lordLevel={lord.level}
        heroDust={user.heroDust || 0}
        bloodRubies={user.bloodRubies || 0}
        craftBuffs={user.craftBuffs || []}
        weeklyLegendaryFree={user.weeklyLegendaryFree || false}
        craftChances={user.craftChances || null}
      />
      </Suspense>
    );
  } else if (activeTab === 'events') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyEventsTab
          quests={dailyQuests}
          onClaim={claimQuest}
          claimingId={claimingQuestId}
          onNavigate={navigateTo}
          returningCampaign={user.returningCampaign}
          returningClaimingId={returningClaimingId}
          onReturningClaim={claimReturningQuest}
          userId={userId}
          dailyActivity={user.dailyActivity}
          user={user}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'shop') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyShopTab userId={userId} resources={user.resources} localBonus={localBonus} onUserUpdate={setUser} vip={user.vip} user={user} onNavigate={handleShopNavigate} />
      </Suspense>
    );
  } else if (activeTab === 'market') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyMarketTab userId={userId} user={user} onUserUpdate={setUser} onError={reportError} />
      </Suspense>
    );
  } else if (activeTab === 'offer') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyLimitedOfferTab
          userId={userId}
          onInvite={() => navigateTo('profile')}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'rating') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyRatingTab
          userId={userId}
          seasonEndAt={user.gameSeason?.endAt}
          lordNick={lordNick}
          lord={lord}
          wins={winsDisplay}
          losses={lossesDisplay}
          power={power}
          heroes={user.heroes}
          mapProgress={mapProgress}
          mapWorldUnlock={mapWorldUnlock}
          season={user.season}
          guildId={user.guildId}
          towerFloor={user.towerFloor}
          pveTier={user.pveTier}
          lordAvatarTemplateId={user.lordAvatarTemplateId}
          avatarRevision={avatarRevision}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'mines') {
    content = territoryBattleResult ? (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyBattleAnimationView
          battleResult={territoryBattleResult}
          battleMeta={territoryBattleMeta}
          onDone={resetTerritoryBattle}
          onBackToArena={resetTerritoryBattle}
          onUpgradeTeam={() => navigate('heroes')}
          backLabel={t('territory.backToTerritory')}
          outcomeContext={{
            mode: 'territory',
            resType: territoryBattleMeta?.resType,
            guardName: territoryBattleMeta?.guardName,
            guardNameKey: territoryBattleMeta?.guardNameKey,
            captured: territoryBattleMeta?.captured,
            lordXp: territoryBattleResult?.winner === 'A' ? 20 : 0,
            heroDust: territoryBattleResult?.winner === 'A' ? 2 : 0,
          }}
        />
      </Suspense>
    ) : (
      <Suspense fallback={<TabLoadingFallback />}>
      <LazyTerritoryTab
        territory={user.territory}
        territorySlots={user.territorySlots}
        territoryStats={user.territoryStats}
        territorySquads={user.territorySquads}
        freeSquads={user.freeSquads}
        squadPowers={user.squadPowers}
        castleLevel={user.castleLevel}
        onAttack={territoryAttack}
        onCollect={territoryCollect}
        onCollectAll={territoryCollectAll}
        onRelease={territoryRelease}
        onExpand={territoryExpand}
        resources={displayResources}
        lordLevel={lord.level}
        bonusMult={territoryBonusMultClient(user)}
        attackBusy={territoryAttackBusy}
      />
      </Suspense>
    );
  } else if (activeTab === 'guild') {
    content = (
      <Suspense fallback={<div className="tab-content"><p className="empty-text">{t('common.loading')}</p></div>}>
        <LazyAllianceTab
          userId={userId}
          resources={displayResources}
          onHome={() => { setCastleSubView(null); setActiveTab('home'); }}
          heroes={user.heroes}
          battleTeam={battleTeam}
          squads={user.squads}
          squadPowers={user.squadPowers}
          freeSquads={user.freeSquads}
          lordLevel={lord.level}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'worldBoss' || activeTab === 'dailyBoss') {
    // dailyBoss оставлен алиасом: у игроков в localStorage может лежать
    // старая активная вкладка, и без него они попали бы в пустой экран.
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyWorldBossTab
          userId={userId}
          lordLevel={lord.level}
          onUserUpdate={setUser}
          onHome={() => navigate('home')}
          resources={displayResources}
          shards={user.materials?.world_boss_shard || 0}
        />
      </Suspense>
    );
  } else if (activeTab === 'bossShop') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyBossShopTab userId={userId} onUserUpdate={setUser} onNavigate={navigate} />
      </Suspense>
    );
  } else if (activeTab === 'chest') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyChestTab backpackItems={user.backpackItems} userId={userId} onUserUpdate={setUser} onError={reportError} />
      </Suspense>
    );
  }
  // Per-tab boundary: падение одной вкладки не роняет приложение;
  // key={activeTab} сбрасывает ошибку при смене раздела.
  return (
    <TabErrorBoundary key={activeTab} tab={activeTab} t={t} onHome={() => navigate('home')}>
      {content}
    </TabErrorBoundary>
  );
}
