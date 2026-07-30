import { lazy } from 'react';

const LazyWalletTab = lazy(() => import('../tabs/WalletTab'));
const LazyAllianceTab = lazy(() => import('../tabs/AllianceTab'));
const LazyExpertiseTab = lazy(() => import('../tabs/ExpertiseTab'));
const LazyShopTab = lazy(() => import('../tabs/ShopTab'));
const LazyMarketTab = lazy(() => import('../tabs/MarketTab'));
const LazyLimitedOfferTab = lazy(() => import('../tabs/LimitedOfferTab'));
const LazyRatingTab = lazy(() => import('../tabs/RatingTab'));
const LazyEventsTab = lazy(() => import('../tabs/EventsTab'));
const LazyBattleTab = lazy(() => import('../tabs/BattleTab'));
// Именованный экспорт BattleAnimationView — для боя за территорию (иначе
// ReferenceError, ErrorBoundary сбрасывал экран → «Атаковать» ничего не делал).
const LazyBattleAnimationView = lazy(() =>
  import('../tabs/BattleTab').then((m) => ({ default: m.BattleAnimationView })));
const LazyHeroesTab = lazy(() => import('../tabs/HeroesTab'));
const LazyProfileTab = lazy(() => import('../tabs/ProfileTab'));
const LazyWorldBossTab = lazy(() => import('../tabs/WorldBossTab'));

export { LazyWalletTab, LazyAllianceTab, LazyExpertiseTab, LazyShopTab, LazyMarketTab, LazyLimitedOfferTab, LazyRatingTab, LazyEventsTab, LazyBattleTab, LazyBattleAnimationView, LazyHeroesTab, LazyProfileTab, LazyWorldBossTab };
