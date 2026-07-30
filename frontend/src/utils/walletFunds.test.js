// Предпроверка кошелька: чем игрок реально может заплатить.
// Три сценария беты: (1) USDC есть и хватает, (2) USDC-аккаунта нет вовсе
// (главная причина нулевой конверсии), (3) не хватает ничего.
import { describe, it, expect, beforeEach } from 'vitest';
import {
  fetchWalletFunds,
  evaluatePaymentOptions,
  pickSmartCurrency,
  usdcNeededRaw,
  solNeededLamports,
  loadRememberedCurrency,
  saveRememberedCurrency,
  formatSol,
  formatUsdc,
  FEE_BUFFER_LAMPORTS,
  LAMPORTS_PER_SOL,
} from './walletFunds';

const OWNER = 'DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK';
const MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const ATA = 'AtA111111111111111111111111111111111111111';
const RPC = 'https://example.test/api/real-shop/rpc';

/**
 * Фейковый прокси. Запросы ОДИНОЧНЫЕ: тариф Helius на проде отвечает на батч
 * «-32403 Batch requests are only available for paid plans», поэтому массив в
 * теле — регрессия, и тест её ловит.
 */
function rpcResponder({ lamports, ataExists, usdcAmount, seen }) {
  return async (_url, opts) => {
    const body = JSON.parse(opts.body);
    expect(Array.isArray(body), 'батч-запросы не поддерживаются тарифом RPC').toBe(false);
    // Только методы из whitelist прокси (backend/rpc-proxy.js).
    expect(['getBalance', 'getAccountInfo', 'getTokenAccountBalance']).toContain(body.method);
    if (seen) seen.push(body.method);
    if (body.method === 'getBalance') {
      return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result: { value: lamports } }) };
    }
    if (body.method === 'getAccountInfo') {
      return {
        ok: true,
        json: async () => ({
          jsonrpc: '2.0',
          id: 1,
          result: { value: ataExists ? { lamports: 2039280, data: ['', 'base64'] } : null },
        }),
      };
    }
    return {
      ok: true,
      json: async () => (ataExists
        ? { jsonrpc: '2.0', id: 1, result: { value: { amount: String(usdcAmount), decimals: 6 } } }
        : { jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'could not find account' } }),
    };
  };
}

const deriveAta = async () => ATA;

describe('fetchWalletFunds — балансы одним батчем', () => {
  it('кошелёк с USDC: аккаунт есть, баланс прочитан (3 одиночных вызова)', async () => {
    const seen = [];
    const funds = await fetchWalletFunds({
      owner: OWNER, usdcMint: MINT, rpcUrl: RPC, deriveAta,
      fetchImpl: rpcResponder({ lamports: 30_000_000, ataExists: true, usdcAmount: 41_500_000, seen }),
    });
    expect(funds).toMatchObject({ ok: true, usdcAtaExists: true, usdcRaw: 41_500_000, solLamports: 30_000_000 });
    expect(funds.usdcAta).toBe(ATA);
    expect(seen.sort()).toEqual(['getAccountInfo', 'getBalance', 'getTokenAccountBalance']);
  });

  it('прокси вернул ошибку батча/тарифа на getBalance → ok:false, без исключения', async () => {
    const funds = await fetchWalletFunds({
      owner: OWNER, usdcMint: MINT, rpcUrl: RPC, deriveAta,
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ jsonrpc: '2.0', error: { code: -32403, message: 'Batch requests are only available for paid plans' } }),
      }),
    });
    expect(funds).toEqual({ ok: false, reason: 'rpc_unavailable' });
  });

  it('кошелёк без USDC-аккаунта: usdcAtaExists=false, баланс 0, ошибка элемента не рушит ответ', async () => {
    const funds = await fetchWalletFunds({
      owner: OWNER, usdcMint: MINT, rpcUrl: RPC, deriveAta,
      fetchImpl: rpcResponder({ lamports: 620_000_000, ataExists: false, usdcAmount: 0 }),
    });
    expect(funds.ok).toBe(true);
    expect(funds.usdcAtaExists).toBe(false);
    expect(funds.usdcRaw).toBe(0);
    expect(funds.solLamports).toBe(620_000_000);
  });

  it('RPC недоступен → ok:false (fail-open, покупку не блокируем)', async () => {
    const funds = await fetchWalletFunds({
      owner: OWNER, usdcMint: MINT, rpcUrl: RPC, deriveAta,
      fetchImpl: async () => { throw new Error('network down'); },
    });
    expect(funds).toEqual({ ok: false, reason: 'rpc_unavailable' });
  });

  it('без кошелька и без конфига — без запросов', async () => {
    expect(await fetchWalletFunds({})).toEqual({ ok: false, reason: 'no_wallet' });
    expect(await fetchWalletFunds({ owner: OWNER })).toEqual({ ok: false, reason: 'not_configured' });
  });
});

describe('evaluatePaymentOptions — три сценария балансов', () => {
  const price = 40;
  const usdcNeed = usdcNeededRaw(price);          // 40_000_000
  const solNeed = solNeededLamports(price, 73.5); // ≈0.5442 SOL

  it('(1) USDC хватает → USDC доступен и рекомендован', () => {
    const o = evaluatePaymentOptions({
      funds: { ok: true, usdcAtaExists: true, usdcRaw: 50_000_000, solLamports: 20_000_000 },
      usdcNeeded: usdcNeed, solNeeded: solNeed,
    });
    expect(o.usdc.available).toBe(true);
    expect(o.usdc.reason).toBe('ok');
    expect(o.recommended).toBe('USDC');
    // SOL при этом честно помечен как недостаточный (0.02 SOL против ≈0.55).
    expect(o.sol.available).toBe(false);
    expect(o.sol.reason).toBe('low_balance');
  });

  it('(2) USDC-аккаунта нет, SOL хватает → USDC no_ata, рекомендован SOL', () => {
    const o = evaluatePaymentOptions({
      funds: { ok: true, usdcAtaExists: false, usdcRaw: 0, solLamports: 620_000_000 },
      usdcNeeded: usdcNeed, solNeeded: solNeed,
    });
    expect(o.usdc.available).toBe(false);
    expect(o.usdc.reason).toBe('no_ata');
    expect(o.sol.available).toBe(true);
    expect(o.recommended).toBe('SOL');
  });

  it('(2b) USDC-аккаунт есть, но денег мало → low_balance, рекомендован SOL', () => {
    const o = evaluatePaymentOptions({
      funds: { ok: true, usdcAtaExists: true, usdcRaw: 4_200_000, solLamports: 620_000_000 },
      usdcNeeded: usdcNeed, solNeeded: solNeed,
    });
    expect(o.usdc.reason).toBe('low_balance');
    expect(o.recommended).toBe('SOL');
  });

  it('(3) не хватает ничего → recommended=null, обе кнопки остаются активными', () => {
    const o = evaluatePaymentOptions({
      funds: { ok: true, usdcAtaExists: true, usdcRaw: 1_000_000, solLamports: 3_000_000 },
      usdcNeeded: usdcNeed, solNeeded: solNeed,
    });
    expect(o.recommended).toBe(null);
    expect(o.usdc.reason).toBe('low_balance');
    expect(o.sol.reason).toBe('low_balance');
  });

  it('USDC хватает, но нет SOL на комиссию → no_sol_for_fee', () => {
    const o = evaluatePaymentOptions({
      funds: { ok: true, usdcAtaExists: true, usdcRaw: 50_000_000, solLamports: 1000 },
      usdcNeeded: usdcNeed, solNeeded: solNeed,
    });
    expect(o.usdc.available).toBe(false);
    expect(o.usdc.reason).toBe('no_sol_for_fee');
    expect(o.recommended).toBe(null);
  });

  it('SOL считается вместе с комиссией: ровно суммы не хватает', () => {
    const exact = evaluatePaymentOptions({
      funds: { ok: true, usdcAtaExists: false, usdcRaw: 0, solLamports: solNeed },
      usdcNeeded: usdcNeed, solNeeded: solNeed,
    });
    expect(exact.sol.available).toBe(false);
    const withFee = evaluatePaymentOptions({
      funds: { ok: true, usdcAtaExists: false, usdcRaw: 0, solLamports: solNeed + FEE_BUFFER_LAMPORTS },
      usdcNeeded: usdcNeed, solNeeded: solNeed,
    });
    expect(withFee.sol.available).toBe(true);
  });

  it('балансы неизвестны → known:false, ничего не запрещаем и не советуем', () => {
    const o = evaluatePaymentOptions({ funds: { ok: false, reason: 'rpc_unavailable' }, usdcNeeded: usdcNeed, solNeeded: solNeed });
    expect(o.known).toBe(false);
    expect(o.usdc.available).toBe(true);
    expect(o.sol.available).toBe(true);
    expect(o.recommended).toBe(null);
  });

  it('валюта, выключенная в каталоге, недоступна', () => {
    const o = evaluatePaymentOptions({
      funds: { ok: true, usdcAtaExists: true, usdcRaw: 50_000_000, solLamports: 620_000_000 },
      usdcNeeded: usdcNeed, solNeeded: solNeed, currencies: ['SOL'],
    });
    expect(o.usdc.reason).toBe('disabled');
    expect(o.recommended).toBe('SOL');
  });
});

describe('pickSmartCurrency — умный дефолт и память выбора', () => {
  const usdcNeed = usdcNeededRaw(40);
  const solNeed = solNeededLamports(40, 73.5);
  const optionsFor = (funds) => evaluatePaymentOptions({ funds, usdcNeeded: usdcNeed, solNeeded: solNeed });

  it('есть USDC ≥ цены → USDC', () => {
    const o = optionsFor({ ok: true, usdcAtaExists: true, usdcRaw: 50_000_000, solLamports: 20_000_000 });
    expect(pickSmartCurrency({ options: o })).toBe('USDC');
  });

  it('USDC нет/мало, SOL хватает → SOL', () => {
    const o = optionsFor({ ok: true, usdcAtaExists: false, usdcRaw: 0, solLamports: 620_000_000 });
    expect(pickSmartCurrency({ options: o })).toBe('SOL');
  });

  it('не хватает ничего → остаётся выбор игрока (или первая валюта каталога)', () => {
    const o = optionsFor({ ok: true, usdcAtaExists: true, usdcRaw: 0, solLamports: 3_000_000 });
    expect(pickSmartCurrency({ options: o, remembered: 'SOL' })).toBe('SOL');
    expect(pickSmartCurrency({ options: o })).toBe('USDC'); // currencies[0]
  });

  it('запомненный выбор важнее подсказки, если им можно заплатить', () => {
    const o = optionsFor({ ok: true, usdcAtaExists: true, usdcRaw: 50_000_000, solLamports: 620_000_000 });
    expect(o.recommended).toBe('USDC');
    expect(pickSmartCurrency({ options: o, remembered: 'SOL' })).toBe('SOL');
  });

  it('запомненный выбор НЕ оплатить → берём умный дефолт', () => {
    const o = optionsFor({ ok: true, usdcAtaExists: false, usdcRaw: 0, solLamports: 620_000_000 });
    expect(pickSmartCurrency({ options: o, remembered: 'USDC' })).toBe('SOL');
  });

  it('балансы неизвестны → выбор игрока не трогаем', () => {
    const o = optionsFor({ ok: false, reason: 'rpc_unavailable' });
    expect(pickSmartCurrency({ options: o, remembered: 'USDC' })).toBe('USDC');
    expect(pickSmartCurrency({ options: o, remembered: 'SOL' })).toBe('SOL');
  });
});

describe('вспомогательные суммы и память выбора', () => {
  beforeEach(() => { localStorage.clear(); });

  it('usdcNeededRaw / solNeededLamports', () => {
    expect(usdcNeededRaw(40)).toBe(40_000_000);
    expect(usdcNeededRaw(17.99)).toBe(17_990_000);
    expect(usdcNeededRaw(0)).toBe(0);
    expect(solNeededLamports(40, 73.5)).toBe(Math.ceil((40 / 73.5) * LAMPORTS_PER_SOL));
    expect(solNeededLamports(40, 0)).toBe(0); // курс ещё не загрузился
  });

  it('formatSol / formatUsdc', () => {
    expect(formatSol(544_217_687)).toBe('0.544');
    expect(formatSol(2_000_000)).toBe('0.0020');
    expect(formatUsdc(41_500_000)).toBe('41.50');
  });

  it('выбор валюты сохраняется и читается; мусор игнорируется', () => {
    expect(loadRememberedCurrency()).toBe(null);
    saveRememberedCurrency('SOL');
    expect(loadRememberedCurrency()).toBe('SOL');
    saveRememberedCurrency('DOGE');
    expect(loadRememberedCurrency()).toBe('SOL');
  });
});
