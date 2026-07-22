/**
 * Beta / season-transition settings for the browser Solana shop.
 *
 * Safe defaults:
 *   BETA_PURCHASES_CARRY_OVER=1        real-money purchases always carry over
 *   BETA_BATTLE_PASS_CARRY_MODE=beta_only   nothing is auto-converted
 *
 * Real payments stay governed by REAL_SHOP_ENABLED / REAL_SHOP_DRY_RUN (shop-config).
 */
const BATTLE_PASS_CARRY_MODES = ['beta_only', 'convert_to_season_1', 'compensate_with_diamonds'];
const DEFAULT_CARRY_MODE = 'beta_only';
// Diamonds granted per season/elite pass when compensate_with_diamonds is chosen.
const COMPENSATION_DIAMONDS = { premium: 1000, elite: 1500 };

function getBetaConfig() {
  const carryOverRaw = (process.env.BETA_PURCHASES_CARRY_OVER ?? '1').toString().trim();
  const purchasesCarryOver = carryOverRaw !== '0' && carryOverRaw.toLowerCase() !== 'false';

  const modeRaw = (process.env.BETA_BATTLE_PASS_CARRY_MODE || DEFAULT_CARRY_MODE).trim();
  const battlePassCarryMode = BATTLE_PASS_CARRY_MODES.includes(modeRaw) ? modeRaw : DEFAULT_CARRY_MODE;

  return {
    purchasesCarryOver,
    battlePassCarryMode,
    battlePassCarryModes: BATTLE_PASS_CARRY_MODES,
    compensationDiamonds: COMPENSATION_DIAMONDS,
  };
}

/**
 * Apply the configured Battle Pass carry-over when moving from a beta season to
 * season 1. Nothing is chosen automatically — the mode comes from env, and this
 * runs only when explicitly invoked by a migration step.
 *
 * @param {object} user
 * @param {string} fromSeasonId  beta season the pass was bought in
 * @param {string} toSeasonId    target (season 1) id
 * @param {(n:number)=>void} grantDiamonds  callback to credit diamonds safely
 * @returns {{ mode:string, applied:string, diamonds?:number }}
 */
function applyBattlePassCarry(user, fromSeasonId, toSeasonId, grantDiamonds) {
  const cfg = getBetaConfig();
  const owned = user?.battlePassOwnership?.[fromSeasonId];
  if (!owned || !owned.premium) return { mode: cfg.battlePassCarryMode, applied: 'none' };

  if (cfg.battlePassCarryMode === 'beta_only') {
    return { mode: 'beta_only', applied: 'kept_in_beta' };
  }

  if (cfg.battlePassCarryMode === 'convert_to_season_1') {
    if (!user.battlePass) user.battlePass = {};
    user.battlePass[toSeasonId] = {
      ...(user.battlePass[toSeasonId] || {}),
      premium: true,
      elite: !!owned.elite || !!user.battlePass[toSeasonId]?.elite,
      carriedFrom: fromSeasonId,
      purchasedAt: Date.now(),
    };
    if (!user.battlePassOwnership) user.battlePassOwnership = {};
    user.battlePassOwnership[toSeasonId] = {
      ...(user.battlePassOwnership[toSeasonId] || {}),
      premium: true,
      elite: !!owned.elite,
      carriedFrom: fromSeasonId,
      at: Date.now(),
    };
    return { mode: 'convert_to_season_1', applied: 'converted' };
  }

  // compensate_with_diamonds
  const diamonds = owned.elite ? cfg.compensationDiamonds.elite : cfg.compensationDiamonds.premium;
  if (typeof grantDiamonds === 'function') grantDiamonds(diamonds);
  return { mode: 'compensate_with_diamonds', applied: 'compensated', diamonds };
}

module.exports = {
  BATTLE_PASS_CARRY_MODES,
  DEFAULT_CARRY_MODE,
  getBetaConfig,
  applyBattlePassCarry,
};
