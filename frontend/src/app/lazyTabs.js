import { lazyTab } from './lazyWithRetry';

const LazyWalletTab = lazyTab(() => import('../tabs/WalletTab'), 'WalletTab');
const LazyAllianceTab = lazyTab(() => import('../tabs/AllianceTab'), 'AllianceTab');
const LazyExpertiseTab = lazyTab(() => import('../tabs/ExpertiseTab'), 'ExpertiseTab');
const LazyShopTab = lazyTab(() => import('../tabs/ShopTab'), 'ShopTab');
const LazyMarketTab = lazyTab(() => import('../tabs/MarketTab'), 'MarketTab');
const LazyLimitedOfferTab = lazyTab(() => import('../tabs/LimitedOfferTab'), 'LimitedOfferTab');
const LazyRatingTab = lazyTab(() => import('../tabs/RatingTab'), 'RatingTab');
const LazyEventsTab = lazyTab(() => import('../tabs/EventsTab'), 'EventsTab');
const LazyBattleTab = lazyTab(() => import('../tabs/BattleTab'), 'BattleTab');
// Именованный экспорт BattleAnimationView — для боя за территорию (иначе
// ReferenceError, ErrorBoundary сбрасывал экран → «Атаковать» ничего не делал).
const LazyBattleAnimationView = lazyTab(() =>
  import('../tabs/BattleTab').then((m) => ({ default: m.BattleAnimationView })), 'BattleAnimationView');
const LazyHeroesTab = lazyTab(() => import('../tabs/HeroesTab'), 'HeroesTab');
const LazyProfileTab = lazyTab(() => import('../tabs/ProfileTab'), 'ProfileTab');
const LazyWorldBossTab = lazyTab(() => import('../tabs/WorldBossTab'), 'WorldBossTab');
const LazyBossShopTab = lazyTab(() => import('../tabs/BossShopTab'), 'BossShopTab');

export { LazyWalletTab, LazyAllianceTab, LazyExpertiseTab, LazyShopTab, LazyMarketTab, LazyLimitedOfferTab, LazyRatingTab, LazyEventsTab, LazyBattleTab, LazyBattleAnimationView, LazyHeroesTab, LazyProfileTab, LazyWorldBossTab, LazyBossShopTab };
