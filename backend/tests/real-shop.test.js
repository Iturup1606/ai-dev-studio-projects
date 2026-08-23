const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

describe('real shop catalog', () => {
  const { getRealShopProduct, listPublicCatalog, publicProduct } = require('../shop-catalog');

  it('uses a single USD price (priceUsd) as the source of truth — no per-currency prices', () => {
    const cards = getRealShopProduct('starter_summon_10');
    assert.equal(cards.priceUsd, 10);
    assert.equal(cards.discountPercent, 50);
    assert.equal(cards.oneTime, true);
    // No hardcoded per-currency prices anywhere in the catalog.
    assert.equal(cards.prices, undefined);
    assert.equal(cards.originalPrice, undefined);
    assert.equal(getRealShopProduct('resources_starter').prices, undefined);
  });

  it('exposes priceUsd + finalPriceUsd (discount applied once)', () => {
    const cards = publicProduct(getRealShopProduct('starter_summon_10'));
    assert.equal(cards.priceUsd, 10);
    assert.equal(cards.finalPriceUsd, 5); // 10 − 50%
    const d2000 = publicProduct(getRealShopProduct('diamonds_2000'));
    assert.equal(d2000.priceUsd, 20);
    assert.equal(d2000.finalPriceUsd, 18); // 20 − 10%
    const d5000 = publicProduct(getRealShopProduct('diamonds_5000'));
    assert.equal(d5000.priceUsd, 50);
    assert.equal(d5000.finalPriceUsd, 42.5); // 50 − 15%
    const res = publicProduct(getRealShopProduct('resources_starter'));
    assert.equal(res.priceUsd, 4);
    assert.equal(res.finalPriceUsd, 4); // no discount
    assert.equal(res.discountPercent, null);
  });

  it('public catalog is currency-agnostic (USD only, no baked SOL price)', () => {
    const list = listPublicCatalog();
    const d = list.find((x) => x.productId === 'diamonds_1000');
    assert.equal(d.paymentType, 'crypto');
    assert.equal(d.priceUsd, 10);
    assert.equal(d.finalPriceUsd, 10);
    assert.equal(d.prices, undefined);
  });

  it('sells chests, resources, cosmetics, battle pass and hero packs (crypto, USD-priced)', () => {
    const list = listPublicCatalog();
    // cosmetic_arena_crown снят с продажи (2.0.22) — витрина его больше не
    // показывает, проверяем на оставшейся косметике-эквиваленте нет: категория
    // косметики опустела целиком, поэтому её здесь и не ждём.
    for (const id of ['chest_epic', 'resources_starter', 'battle_pass_premium', 'hero_pack_epic', 'special_offer_starter']) {
      const p = list.find((x) => x.productId === id);
      assert.ok(p, `missing ${id}`);
      assert.equal(p.paymentType, 'crypto', `${id} should be crypto`);
      assert.ok(p.finalPriceUsd > 0, `${id} needs a USD price`);
    }
  });
});

describe('real shop pricing — USD single source of truth', () => {
  const {
    computeFinalPriceUsd,
    usdcRawFromUsd,
    lamportsFromUsd,
    buildQuote,
  } = require('../shop-pricing');

  it('USDC charges exactly the USD price (1 USDC = 1 USD, 6 decimals)', () => {
    assert.equal(usdcRawFromUsd(2, 6), '2000000');
    assert.equal(usdcRawFromUsd(4, 6), '4000000');
    assert.equal(usdcRawFromUsd(5, 6), '5000000');
    assert.equal(usdcRawFromUsd(10, 6), '10000000');
    assert.equal(usdcRawFromUsd(18, 6), '18000000');
  });

  it('SOL amount = priceUsd / solUsdPrice → lamports', () => {
    // $4 at SOL=$100 → 0.04 SOL
    assert.deepEqual(lamportsFromUsd(4, 100), { solAmount: 0.04, amountLamports: '40000000' });
    // $4 at SOL=$200 → 0.02 SOL
    assert.deepEqual(lamportsFromUsd(4, 200), { solAmount: 0.02, amountLamports: '20000000' });
  });

  it('applies discount exactly once, to priceUsd', () => {
    const p = computeFinalPriceUsd({ priceUsd: 4, discountPercent: 15 });
    assert.equal(p.priceUsd, 4);
    assert.equal(p.finalPriceUsd, 3.4); // 15% off $4
    assert.equal(p.discountPercent, 15);
  });

  it('SOL amount after discount is computed from finalPriceUsd, not priceUsd', () => {
    // $4 −15% = $3.40; at SOL=$100 → 0.034 SOL, NOT 0.04
    const q = buildQuote({ priceUsd: 4, discountPercent: 15 }, 'SOL', {
      solUsdPrice: 100, quoteTtlMs: 180000, now: 1_000,
    });
    assert.equal(q.ok, true);
    assert.equal(q.quote.finalPriceUsd, 3.4);
    assert.equal(q.quote.amountLamports, '34000000'); // 0.034 SOL
    assert.equal(q.quote.amountRaw, '34000000');
    // discount is not re-applied after conversion
    assert.equal(q.quote.solUsdPrice, 100);
    assert.equal(q.quote.quotedAt, 1_000);
    assert.equal(q.quote.expiresAt, 181_000);
  });

  it('USDC quote after discount charges finalPriceUsd exactly', () => {
    const q = buildQuote({ priceUsd: 4, discountPercent: 15 }, 'USDC', {
      usdcDecimals: 6, quoteTtlMs: 1800000, now: 0,
    });
    assert.equal(q.ok, true);
    assert.equal(q.quote.amountRaw, '3400000'); // $3.40
    assert.equal(q.quote.displayAmount, 3.4);
    assert.equal(q.quote.solUsdPrice, null);
  });

  it('SOL quote fails cleanly without a rate (never falls back to a stale price)', () => {
    const q = buildQuote({ priceUsd: 4 }, 'SOL', { solUsdPrice: null, now: 0 });
    assert.equal(q.ok, false);
  });

  it('the required test prices convert 1:1 to USDC', () => {
    for (const usd of [2, 4, 5, 10, 18]) {
      const q = buildQuote({ priceUsd: usd }, 'USDC', { usdcDecimals: 6, now: 0 });
      assert.equal(q.quote.amountRaw, String(usd * 1_000_000), `USDC $${usd}`);
      assert.equal(q.quote.finalPriceUsd, usd);
    }
  });
});

describe('real shop orders', () => {
  const {
    createOrder,
    getOrder,
    buildOrderMemo,
    parseMemoOrderId,
    usdcToRaw,
    solToLamports,
  } = require('../shop-orders');

  it('builds and parses order memo', () => {
    const memo = buildOrderMemo('ord_test123');
    assert.match(memo, /order:ord_test123/);
    assert.equal(parseMemoOrderId(memo), 'ord_test123');
  });

  it('converts USDC and SOL amounts to raw', () => {
    assert.equal(usdcToRaw(10, 6), '10000000');
    assert.equal(solToLamports(0.075), '75000000');
  });

  it('createOrder fails when shop disabled', async () => {
    const prev = process.env.REAL_SHOP_ENABLED;
    process.env.REAL_SHOP_ENABLED = '0';
    const result = await createOrder({ userId: 'guest_x', productId: 'diamonds_1000', currency: 'USDC' });
    if (prev === undefined) delete process.env.REAL_SHOP_ENABLED;
    else process.env.REAL_SHOP_ENABLED = prev;
    assert.equal(result.ok, false);
  });
});

describe('real shop fulfillment eligibility', () => {
  const { canPurchaseProduct } = require('../shop-fulfillment');
  const { getRealShopProduct } = require('../shop-catalog');

  it('blocks duplicate founder pack', () => {
    const product = getRealShopProduct('founder_pack');
    const user = { founderBadge: true, ownedCosmetics: [], realShopPurchases: [], battlePass: {} };
    const r = canPurchaseProduct(user, product);
    assert.equal(r.ok, false);
  });

  it('includes season pass products at $10 and $30', () => {
    const standard = getRealShopProduct('season_pass_standard');
    const elite = getRealShopProduct('season_pass_elite');
    assert.equal(standard.priceUsd, 10);
    assert.equal(elite.priceUsd, 30);
    assert.ok(standard.reward.battlePassPremium);
    assert.ok(elite.reward.battlePassElite);
  });

  it('blocks duplicate season premium in same season', () => {
    const { currentSeasonInfo } = require('../pvp-season');
    const season = currentSeasonInfo();
    const product = getRealShopProduct('season_pass_standard');
    const user = { battlePass: { [season.seasonId]: { premium: true } } };
    const r = canPurchaseProduct(user, product);
    assert.equal(r.ok, false);
  });
});

describe('real shop treasury & dry run', () => {
  const { getRealShopConfig, publicRealShopConfig } = require('../shop-config');
  const { validateTreasuryAddress, shortenSolanaAddress } = require('../shop-treasury');
  const { verifyDryRunPayment } = require('../shop-payment-service');

  const TREASURY = '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9kg2A';

  it('validates official treasury address', () => {
    const v = validateTreasuryAddress(TREASURY);
    assert.equal(v.ok, true);
    assert.equal(v.address, TREASURY);
    assert.equal(shortenSolanaAddress(TREASURY), '4Xqq...kg2A');
  });

  it('dry run is enabled only with REAL_SHOP_DRY_RUN=1', () => {
    const prev = process.env.REAL_SHOP_DRY_RUN;
    process.env.REAL_SHOP_DRY_RUN = '1';
    assert.equal(getRealShopConfig().dryRun, true);
    if (prev === undefined) delete process.env.REAL_SHOP_DRY_RUN;
    else process.env.REAL_SHOP_DRY_RUN = prev;
  });

  it('verifyDryRunPayment simulates order without on-chain tx', () => {
    const prevDry = process.env.REAL_SHOP_DRY_RUN;
    const prevTreasury = process.env.REAL_SHOP_TREASURY_ADDRESS;
    const prevEnabled = process.env.REAL_SHOP_ENABLED;
    const prevRpc = process.env.REAL_SHOP_RPC_URL;
    process.env.REAL_SHOP_ENABLED = '1';
    process.env.REAL_SHOP_RPC_URL = 'https://api.mainnet-beta.solana.com';
    process.env.REAL_SHOP_TREASURY_ADDRESS = TREASURY;
    process.env.REAL_SHOP_DRY_RUN = '1';

    const order = {
      orderId: 'ord_test_dry',
      status: 'pending',
      network: 'mainnet-beta',
      recipientAddress: TREASURY,
      currency: 'USDC',
      amountRaw: '1000000',
      expiresAt: Date.now() + 60000,
    };
    const r = verifyDryRunPayment(order, { walletAddress: 'DryWallet111' });
    assert.equal(r.ok, true);
    assert.equal(r.dryRun, true);
    assert.match(r.txSignature, /^dryrun_ord_test_dry_/);

    process.env.REAL_SHOP_DRY_RUN = prevDry;
    process.env.REAL_SHOP_TREASURY_ADDRESS = prevTreasury;
    process.env.REAL_SHOP_ENABLED = prevEnabled;
    process.env.REAL_SHOP_RPC_URL = prevRpc;
  });

  it('public config exposes shortened treasury when ready', () => {
    const prevTreasury = process.env.REAL_SHOP_TREASURY_ADDRESS;
    const prevEnabled = process.env.REAL_SHOP_ENABLED;
    const prevRpc = process.env.REAL_SHOP_RPC_URL;
    process.env.REAL_SHOP_ENABLED = '1';
    process.env.REAL_SHOP_RPC_URL = 'https://api.mainnet-beta.solana.com';
    process.env.REAL_SHOP_TREASURY_ADDRESS = TREASURY;
    const pub = publicRealShopConfig();
    assert.equal(pub.treasuryAddressShort, '4Xqq...kg2A');
    // Приватный RPC (ключ Helius) не должен уходить в публичный /api/real-shop/catalog.
    assert.equal('rpcUrl' in pub, false);
    process.env.REAL_SHOP_TREASURY_ADDRESS = prevTreasury;
    process.env.REAL_SHOP_ENABLED = prevEnabled;
    process.env.REAL_SHOP_RPC_URL = prevRpc;
  });
});

describe('pvp season premium track', () => {
  const {
    claimSeasonTier,
    applySeasonTierClaim,
    publicSeasonState,
    currentSeasonInfo,
    ensurePvpSeasonUser,
  } = require('../pvp-season');

  it('exposes premium and elite rewards when pass active', () => {
    const season = currentSeasonInfo();
    const user = {
      seasonId: season.seasonId,
      seasonPoints: 700,
      seasonRewardsClaimed: [],
      seasonPremiumRewardsClaimed: [],
      seasonEliteRewardsClaimed: [],
      battlePass: { [season.seasonId]: { premium: true, elite: true } },
    };
    ensurePvpSeasonUser(user);
    const state = publicSeasonState(user);
    assert.equal(state.premiumActive, true);
    assert.equal(state.eliteActive, true);
    const goldTier = state.tiers.find((t) => t.id === 'gold');
    assert.ok(goldTier.premiumClaimable);
    assert.ok(goldTier.eliteClaimable);
  });

  it('claimSeasonTier validates premium pass requirement', () => {
    const season = currentSeasonInfo();
    const user = {
      seasonId: season.seasonId,
      seasonPoints: 700,
      seasonRewardsClaimed: [],
      seasonPremiumRewardsClaimed: [],
      seasonEliteRewardsClaimed: [],
      battlePass: {},
    };
    ensurePvpSeasonUser(user);
    const r = claimSeasonTier(user, 'gold', 'premium');
    assert.equal(r.ok, false);
    assert.equal(r.status, 403);
  });

  it('applySeasonTierClaim records premium claim separately', () => {
    const season = currentSeasonInfo();
    const user = {
      seasonId: season.seasonId,
      seasonPoints: 700,
      seasonRewardsClaimed: [],
      seasonPremiumRewardsClaimed: [],
      seasonEliteRewardsClaimed: [],
      battlePass: { [season.seasonId]: { premium: true } },
    };
    ensurePvpSeasonUser(user);
    const prep = claimSeasonTier(user, 'gold', 'premium');
    assert.equal(prep.ok, true);
    applySeasonTierClaim(user, 'gold', 'premium');
    assert.ok(user.seasonPremiumRewardsClaimed.includes('gold'));
    assert.equal(user.seasonRewardsClaimed.includes('gold'), false);
  });
});
