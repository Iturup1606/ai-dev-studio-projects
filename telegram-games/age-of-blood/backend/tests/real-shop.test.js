const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

describe('real shop catalog', () => {
  const { getRealShopProduct, listPublicCatalog } = require('../shop-catalog');
  const { getRealShopConfig } = require('../shop-config');

  it('includes starter packs', () => {
    const epic = getRealShopProduct('starter_epic_bundle');
    const cards = getRealShopProduct('starter_summon_10');
    assert.ok(epic.reward.epicHero);
    assert.ok(epic.reward.epicEquipment);
    assert.equal(cards.prices.USDC, 5);
    assert.equal(cards.originalPrice.USDC, 10);
    assert.equal(cards.discountPercent, 50);
    assert.equal(cards.oneTime, true);
  });

  it('includes diamond tiers with discounts', () => {
    assert.equal(getRealShopProduct('diamonds_1000').prices.USDC, 10);
    assert.equal(getRealShopProduct('diamonds_2000').prices.USDC, 18);
    assert.equal(getRealShopProduct('diamonds_2000').discountPercent, 10);
    assert.equal(getRealShopProduct('diamonds_5000').prices.USDC, 42.5);
    assert.equal(getRealShopProduct('diamonds_5000').discountPercent, 15);
  });

  it('public catalog respects currency flags', () => {
    const cfg = { usdcEnabled: true, solEnabled: false };
    const list = listPublicCatalog(cfg);
    const d = list.find((x) => x.productId === 'diamonds_1000');
    assert.ok(d.prices.USDC);
    assert.equal(d.prices.SOL, undefined);
    assert.equal(d.paymentType, 'crypto');
  });

  it('sells chests, resources, cosmetics, battle pass and hero packs for SOL/USDC', () => {
    const cfg = { usdcEnabled: true, solEnabled: true };
    const list = listPublicCatalog(cfg);
    for (const id of ['chest_epic', 'resources_starter', 'cosmetic_arena_crown', 'battle_pass_premium', 'hero_pack_epic', 'special_offer_starter']) {
      const p = list.find((x) => x.productId === id);
      assert.ok(p, `missing ${id}`);
      assert.equal(p.paymentType, 'crypto', `${id} should be crypto`);
      assert.ok(p.prices.USDC > 0 && p.prices.SOL > 0, `${id} needs USDC+SOL prices`);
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

  it('createOrder fails when shop disabled', () => {
    const prev = process.env.REAL_SHOP_ENABLED;
    process.env.REAL_SHOP_ENABLED = '0';
    const result = createOrder({ userId: 'guest_x', productId: 'diamonds_1000', currency: 'USDC' });
    if (prev === undefined) delete process.env.REAL_SHOP_ENABLED;
    else process.env.REAL_SHOP_ENABLED = prev;
    assert.equal(result.ok, false);
  });

  it('order carries provider, seasonId, treasury and audit fields', () => {
    const snap = ['REAL_SHOP_ENABLED', 'REAL_SHOP_RPC_URL', 'REAL_SHOP_TREASURY_ADDRESS'].map((k) => [k, process.env[k]]);
    process.env.REAL_SHOP_ENABLED = '1';
    process.env.REAL_SHOP_RPC_URL = 'https://rpc.example.com';
    process.env.REAL_SHOP_TREASURY_ADDRESS = '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9Kg2A';
    try {
      const r = createOrder({ userId: 'guest_o', productId: 'diamonds_1000', currency: 'USDC' });
      assert.equal(r.ok, true);
      const o = r.order;
      assert.equal(o.provider, 'solana');
      assert.equal(o.currency, 'USDC');
      assert.equal(o.network, 'mainnet-beta');
      assert.equal(o.treasuryAddress, '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9Kg2A');
      assert.equal(o.buyerWallet, null);
      assert.ok(o.seasonId);
      assert.ok(o.expectedAmount);
      assert.equal(o.receivedAmount, null);
    } finally {
      snap.forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; });
    }
  });
});

describe('permanent purchase registry', () => {
  const { recordPermanentPurchase, ensureRealShopUserFields } = require('../shop-fulfillment');

  function order(extra = {}) {
    return {
      orderId: 'ord_1', userId: 'u1', productId: 'diamonds_1000', category: 'diamonds',
      provider: 'solana', currency: 'USDC', amount: 10, expectedAmount: '10000000',
      receivedAmount: '10000000', treasuryAddress: 'T', buyerWallet: 'W',
      transactionSignature: 'sig1', seasonId: 's0', ...extra,
    };
  }

  it('records a crypto purchase and diamonds; idempotent per orderId', () => {
    const user = {};
    recordPermanentPurchase(user, order(), { category: 'diamonds' }, { crystals: 1000 });
    recordPermanentPurchase(user, order(), { category: 'diamonds' }, { crystals: 1000 }); // duplicate
    assert.equal(user.purchaseHistory.length, 1);
    assert.equal(user.permanentPurchases.length, 1);
    assert.equal(user.purchasedDiamonds, 1000);
    assert.equal(user.purchaseHistory[0].transactionSignature, 'sig1');
  });

  it('records battle pass ownership and cosmetics', () => {
    const user = {};
    recordPermanentPurchase(user, order({ orderId: 'ord_bp', productId: 'season_pass_elite', category: 'season_pass', transactionSignature: 'sig2' }),
      { category: 'season_pass' }, { battlePassPremium: true, battlePassElite: true, cosmeticId: 'arena_crown' });
    assert.equal(user.battlePassOwnership.s0.premium, true);
    assert.equal(user.battlePassOwnership.s0.elite, true);
    assert.ok(user.purchasedCosmetics.includes('arena_crown'));
  });

  it('skips non-solana orders', () => {
    const user = {};
    recordPermanentPurchase(user, order({ provider: 'crystals', currency: 'CRYSTALS' }), {}, {});
    ensureRealShopUserFields(user);
    assert.equal(user.purchaseHistory.length, 0);
  });
});

describe('battle pass carry modes', () => {
  const { getBetaConfig, applyBattlePassCarry, BATTLE_PASS_CARRY_MODES } = require('../beta-config');

  it('safe defaults: purchases carry over, battle pass beta_only', () => {
    const snap = ['BETA_PURCHASES_CARRY_OVER', 'BETA_BATTLE_PASS_CARRY_MODE'].map((k) => [k, process.env[k]]);
    delete process.env.BETA_PURCHASES_CARRY_OVER;
    delete process.env.BETA_BATTLE_PASS_CARRY_MODE;
    try {
      const c = getBetaConfig();
      assert.equal(c.purchasesCarryOver, true);
      assert.equal(c.battlePassCarryMode, 'beta_only');
      assert.deepEqual(c.battlePassCarryModes, BATTLE_PASS_CARRY_MODES);
    } finally {
      snap.forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; });
    }
  });

  it('convert_to_season_1 grants premium in season 1', () => {
    const prev = process.env.BETA_BATTLE_PASS_CARRY_MODE;
    process.env.BETA_BATTLE_PASS_CARRY_MODE = 'convert_to_season_1';
    try {
      const user = { battlePassOwnership: { beta: { premium: true, elite: false } } };
      const r = applyBattlePassCarry(user, 'beta', 's1');
      assert.equal(r.applied, 'converted');
      assert.equal(user.battlePass.s1.premium, true);
    } finally {
      if (prev === undefined) delete process.env.BETA_BATTLE_PASS_CARRY_MODE;
      else process.env.BETA_BATTLE_PASS_CARRY_MODE = prev;
    }
  });

  it('compensate_with_diamonds grants diamonds instead', () => {
    const prev = process.env.BETA_BATTLE_PASS_CARRY_MODE;
    process.env.BETA_BATTLE_PASS_CARRY_MODE = 'compensate_with_diamonds';
    try {
      const user = { battlePassOwnership: { beta: { premium: true, elite: true } } };
      let credited = 0;
      const r = applyBattlePassCarry(user, 'beta', 's1', (n) => { credited = n; });
      assert.equal(r.applied, 'compensated');
      assert.ok(credited > 0);
    } finally {
      if (prev === undefined) delete process.env.BETA_BATTLE_PASS_CARRY_MODE;
      else process.env.BETA_BATTLE_PASS_CARRY_MODE = prev;
    }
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
    assert.equal(standard.prices.USDC, 10);
    assert.equal(elite.prices.USDC, 30);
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

  const TREASURY = '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9Kg2A';

  it('validates official treasury address', () => {
    const v = validateTreasuryAddress(TREASURY);
    assert.equal(v.ok, true);
    assert.equal(v.address, TREASURY);
    assert.equal(shortenSolanaAddress(TREASURY), '4Xqq...Kg2A');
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
    assert.equal(pub.treasuryAddressShort, '4Xqq...Kg2A');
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
      seasonPoints: 300,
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
      seasonPoints: 300,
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
      seasonPoints: 300,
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
