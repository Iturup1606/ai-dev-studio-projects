import React, { Suspense, lazy } from 'react';
import { useI18n } from '../i18n';
import TopPanel from '../components/TopPanel';
import TabTitleRow from '../components/TabTitleRow';
import TabBackBar from '../components/TabBackBar';
import { sceneBackgroundStyle } from '../constants/sceneBackgrounds';
import Embers from '../components/Embers';
import { isMobileClient } from '../utils/clientDevice';
import TorchFlames from '../components/TorchFlames';
import WelcomeTicketsModal from '../components/WelcomeTicketsModal';
import { battleTeamFromSquad, squadFromBattleTeam } from './gameUiShared';
import { saveSquadToStorage } from '../utils/squadStorage';
import { trackGameEvent } from '../utils/gameAnalytics';
import OfflineIncomeModal from '../components/OfflineIncomeModal';
import { canShowDailyLogin } from './appConstants';
import DailyLoginModal from '../components/DailyLoginModal';
import ModalSheet from '../components/ModalSheet';
import SoonModal from '../components/SoonModal';
import { EquipCraftReveal } from '../components/EquipCraftReveal';
import { EQUIP_SELL_GOLD } from '../utils/backpackItems';
import { heroDisplayName } from '../utils/heroName';
import ResourceFloatLayer from '../components/ResourceFloatLayer';
import TabTransition from '../components/TabTransition';
import BottomNav from '../components/BottomNav';
import { lazyTab } from './lazyWithRetry';
// lazyTab (не голый lazy()): тот же класс риска, что у вкладок — тихий
// resolve() без default (старый WebView/service-worker) валил экран пропуска
// с "Cannot read properties of undefined (reading 'default')" мимо всех
// перехватчиков. У пропуска УЖЕ был похожий краш (см. комментарий у рендера
// ниже про displayResources) — тот же класс защиты сюда.
// Светлый редизайн экрана пропуска: рендерим tabs/SeasonPassTab, тёмная
// components/SeasonPassModal сохранена, но больше не подключается.
const LazySeasonPassTab = lazyTab(() => import('../tabs/SeasonPassTab'), 'SeasonPassTab');
const LazyOnboardingGuide = lazy(() => import('../components/OnboardingGuide'));
// Вестник (почта/соц.) открывается редко и по кнопке — отдельным чанком,
// по тем же причинам, что и SeasonPassModal выше.
const LazyVestnikModal = lazyTab(() => import('../components/VestnikModal'), 'VestnikModal');

// Корневой layout GameApp (scene, модалки, TopPanel, BottomNav) — перенесён как есть.
export default function GameLayout(props) {
  const { activeSquad, activeTab, castleSubView, claimExpedition, content, contentAreaClass, craftReveal, dailyClaimBusy, displayResources, error, expedition, expeditionTimeLeft, goToCastleUpgrade, handleDailyClaim, handleOnboardingNext, handleOnboardingSkip, handleSellEquip, inBattle, lord, lordAvatarSrc, lordNick, navReturnRef, navigate, offlineIncome, onboardingStep, persistBattleTeam, resourceFloats, scene, sceneKey, setActiveSquadRaw, setActiveTab, setCastleSubView, setCraftReveal, setError, setOfflineIncome, setShardResult, setShowDaily, setShowMail, setShowSeasonPass, setSoonModal, setStarterPulls, setUser, shardResult, showDaily, showMail, showOnboarding, showSeasonPass, soonModal, starterPulls, user, userId } = props;
  const { t } = useI18n();

  // The standalone home-style TopPanel (lord strip + hub ResourceBar) used to
  // render on every sub-page, stacking on top of each tab's own header
  // (TabTitleRow / TabBackBar) and cluttering the view. The home hub already
  // renders its own header + resource bar internally via CastleHubScreen, so
  // this panel is not wanted on sub-pages. Flip to true to restore the old
  // behaviour of showing it on non-home tabs.
  const SHOW_SUBPAGE_TOP_PANEL = false;

  return (
    <div className={`app app--tab-${activeTab} ${inBattle ? 'app--in-battle' : ''}`}>
      <div
        className={`scene-bg scene-${sceneKey} ${activeTab === 'home' ? 'scene-bg--hidden' : ''}`}
        style={activeTab === 'home' ? undefined : sceneBackgroundStyle(sceneKey)}
      >
        <Embers key={sceneKey} variant={scene.variant} count={isMobileClient() ? Math.min(scene.count, 8) : scene.count} />
        <TorchFlames preset={sceneKey} />
      </div>

      {starterPulls && (
        <WelcomeTicketsModal
          pulls={starterPulls}
          onDone={(leaderUid) => {
            const current = battleTeamFromSquad(activeSquad);
            const nextTeam = [leaderUid, ...current.filter((uid) => uid !== leaderUid)].filter(Boolean).slice(0, 3);
            const nextSquad = squadFromBattleTeam(nextTeam);
            setActiveSquadRaw(nextSquad);
            saveSquadToStorage(userId, nextSquad);
            persistBattleTeam(nextTeam);
            trackGameEvent(userId, 'starter_leader_selected', { leaderUid });
            setStarterPulls(null);
          }}
        />
      )}

      {!starterPulls && offlineIncome && (
        <OfflineIncomeModal offline={offlineIncome} onClose={() => setOfflineIncome(null)} />
      )}

      {!starterPulls && !offlineIncome && showDaily && user && canShowDailyLogin(user) && (
        <DailyLoginModal
          streak={user.loginStreak || 1}
          multiplier={user.dailyStreak?.multiplier || 1}
          onClaim={handleDailyClaim}
          onClose={() => setShowDaily(false)}
          claiming={dailyClaimBusy}
        />
      )}

      {shardResult && (
        <ModalSheet title={t('shards.title')} onClose={() => setShardResult(null)}>
          <p className="sheet-desc">{t('shards.gained', { n: shardResult.gained })}</p>
          {shardResult.unlockedHero ? (
            <p className="sheet-desc" style={{color:'#6fcf97',fontWeight:700}}>
              {t('shards.unlocked', { name: heroDisplayName(t, shardResult.unlockedHero) })}
            </p>
          ) : (
            <>
              <div className="profile-xp-bar" style={{marginTop:10}}>
                <div className="profile-xp-fill" style={{ width:`${Math.min(100,Math.round(shardResult.totalShards/shardResult.need*100))}%` }} />
              </div>
              <p className="sheet-desc" style={{marginTop:6}}>{t('shards.progress', { have: shardResult.totalShards, need: shardResult.need })}</p>
            </>
          )}
        </ModalSheet>
      )}

      {soonModal && <SoonModal title={soonModal} onClose={() => setSoonModal(null)} />}
      {showMail && (
        <Suspense fallback={null}>
          <LazyVestnikModal
            userId={userId}
            onClose={() => setShowMail(false)}
            onUserUpdate={setUser}
            mailSummary={user?.mail}
            socialSummary={user?.social}
            allianceId={user?.guildId || null}
            onNavigate={navigate}
          />
        </Suspense>
      )}
      {showSeasonPass && (
        <Suspense fallback={null}>
          {/* Ресурсы берём из displayResources: пропса `resources` у layout нет,
              и обращение к нему роняло весь экран при открытии пропуска. */}
          <LazySeasonPassTab
            userId={userId}
            resources={displayResources || user?.resources || {}}
            onClose={() => setShowSeasonPass(false)}
            onUserUpdate={setUser}
            onNavigate={navigate}
          />
        </Suspense>
      )}

      {craftReveal && (
        <EquipCraftReveal
          item={craftReveal}
          onClose={() => setCraftReveal(null)}
          onSell={async (recipe) => {
            await handleSellEquip(recipe);
            setCraftReveal(null);
          }}
          sellGold={EQUIP_SELL_GOLD[craftReveal.rarity] || 400}
        />
      )}

      {/* На мировом боссе и в альянсе ресурсы рисует сама сцена (плиты в её
          верхней части), поэтому общая панель здесь только мешала бы арту. */}
      {SHOW_SUBPAGE_TOP_PANEL && activeTab !== 'home' && activeTab !== 'worldBoss' && activeTab !== 'guild' && displayResources && !inBattle && !(activeTab === 'castle' && castleSubView === 'altar') && (
        <TopPanel
          resources={displayResources}
          income={user.income}
          lord={lord}
          lordNick={lordNick}
          lordAvatarSrc={lordAvatarSrc}
          expedition={expedition}
          expeditionTimeLeft={expeditionTimeLeft}
          onClaimExpedition={claimExpedition}
          onProfile={() => navigate('profile')}
        />
      )}

      <ResourceFloatLayer floats={resourceFloats} />

      <div
        className={contentAreaClass}
        // 1.6: `.content-area--scene` больше не красит непрозрачный фон —
        // сценовый арт виден на всех вкладках, отдельный override для chest
        // (полностью прозрачный контент) не нужен.
      >
        {error && !inBattle && (
          <div className={`global-error-wrap${typeof error === 'object' && error.action ? ' global-error-wrap--actionable' : ''}`}>
            <p className="global-error">{typeof error === 'string' ? error : error.message}</p>
            {typeof error === 'object' && error.action === 'castle_upgrade' && (
              <button type="button" className="btn btn-tiny global-error-action" onClick={() => { setError(''); goToCastleUpgrade(); }}>
                {t('errors.goCastleUpgrade')}
              </button>
            )}
          </div>
        )}
        <TabTransition tabKey={activeTab}>
          {/* Мировой босс и альянс рисуют свою кнопку «домой» прямо в сцене
              (она часть арта), поэтому общий бар возврата им не нужен. */}
          {activeTab !== 'home' && activeTab !== 'worldBoss' && activeTab !== 'guild' && !inBattle && !(activeTab === 'castle' && castleSubView) && (() => {
            // Магазин/Рынок открываются из Замка → «назад» ведёт в источник (обычно Замок).
            const shopLike = activeTab === 'shop' || activeTab === 'market';
            const backTo = shopLike ? (navReturnRef.current || 'home') : 'home';
            return (
              <TabBackBar
                onBack={() => navigate(backTo)}
                label={backTo === 'castle' ? t('castle.backToCastle').replace(/^‹\s*/, '') : t('common.backHome')}
              />
            );
          })()}
          {content}
        </TabTransition>
      </div>

      <BottomNav
        hidden={inBattle || activeTab !== 'home'}
        active={activeTab}
        lordLevel={lord.level}
        onChange={(key) => { setActiveTab(key); setCastleSubView(null); }}
        onSoon={(label) => setSoonModal(label)}
      />

      {showOnboarding && !inBattle && (
        <Suspense fallback={null}>
          <LazyOnboardingGuide
            step={onboardingStep}
            onNext={handleOnboardingNext}
            onSkip={handleOnboardingSkip}
          />
        </Suspense>
      )}
    </div>
  );
}
