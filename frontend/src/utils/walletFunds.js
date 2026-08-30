/**
 * Предпроверка кошелька для Real Shop: чем игрок РЕАЛЬНО может заплатить.
 *
 * Зачем: раньше магазин по умолчанию ставил USDC, а у типичного игрока в
 * кошельке только SOL. Транзакция собиралась «валидно» (адрес ATA выводится
 * детерминированно даже для несуществующего аккаунта) и падала в симуляции с
 * InvalidAccountData — игрок видел «проверьте баланс и сеть» и уходил.
 *
 * Теперь до создания заказа делаем ОДИН батч-запрос через серверный RPC-прокси
 * (методы уже в whitelist: getBalance / getAccountInfo / getTokenAccountBalance,
 * см. backend/rpc-proxy.js) и по балансам выбираем валюту и текст подсказки.
 *
 * Fail-open: если RPC недоступен, предпроверка НЕ блокирует покупку — оплата
 * по-прежнему защищена серверным гейтом /api/real-shop/simulate. Ложно
 * запретить платёж хуже, чем показать ошибку на шаг позже.
 */
import { ensureBufferPolyfill } from './ensureBuffer';

export const LAMPORTS_PER_SOL = 1_000_000_000;
export const USDC_DECIMALS = 6;
const USDC_UNITS = 10 ** USDC_DECIMALS;

/**
 * Запас SOL на комиссию сети. Перевод стоит 5 000 лампортов, но берём с
 * запасом: приоритетные комиссии и возможное создание ATA казны платит
 * покупатель (~0.00204 SOL ренты).
 */
export const FEE_BUFFER_LAMPORTS = 2_000_000; // 0.002 SOL

export const CURRENCY_STORAGE_KEY = 'aob_shop_currency';

/** Сумма к оплате в минимальных единицах USDC (6 знаков). */
export function usdcNeededRaw(priceUsd) {
  const n = Number(priceUsd);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * USDC_UNITS);
}

/**
 * Сумма к оплате в лампортах по текущему курсу. Это ОЦЕНКА для UI: реальный
 * курс сервер фиксирует в заказе (shop-orders.js), клиент цену не решает.
 */
export function solNeededLamports(priceUsd, solUsdPrice) {
  const usd = Number(priceUsd);
  const rate = Number(solUsdPrice);
  if (!Number.isFinite(usd) || usd <= 0 || !Number.isFinite(rate) || rate <= 0) return 0;
  return Math.ceil((usd / rate) * LAMPORTS_PER_SOL);
}

export function formatSol(lamports) {
  const n = Number(lamports || 0) / LAMPORTS_PER_SOL;
  return n >= 0.1 ? n.toFixed(3) : n.toFixed(4);
}

export function formatUsdc(raw) {
  return (Number(raw || 0) / USDC_UNITS).toFixed(2);
}

/** Адрес USDC-ATA покупателя (детерминированный вывод, аккаунта может не быть). */
async function defaultDeriveAta(owner, mint) {
  // web3.js ждёт глобальный Buffer — полифилл грузим лениво перед импортом.
  await ensureBufferPolyfill();
  const { PublicKey } = await import('@solana/web3.js');
  const {
    getAssociatedTokenAddress, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID,
  } = await import('@solana/spl-token');
  const ata = await getAssociatedTokenAddress(
    new PublicKey(mint), new PublicKey(owner), false, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID,
  );
  return ata.toBase58();
}

/**
 * Один JSON-RPC вызов через прокси. Батчи НЕ используем: тариф Helius на проде
 * отвечает на массив «-32403 Batch requests are only available for paid plans»,
 * то есть предпроверка всегда падала бы в fail-open. Три одиночных запроса идут
 * параллельно — по времени это тот же один раунд.
 */
async function rpcCall(doFetch, rpcUrl, method, params) {
  try {
    const res = await doFetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    if (!res || res.ok === false) return { error: { message: 'http_error' } };
    return await res.json();
  } catch {
    return { error: { message: 'network_error' } };
  }
}

/**
 * Балансы кошелька. Ошибка отдельного вызова (например
 * getTokenAccountBalance по несуществующему ATA) не рушит ответ.
 *
 * @returns {Promise<{ok: boolean, reason?: string, solLamports?: number,
 *   usdcAtaExists?: boolean, usdcRaw?: number, usdcAta?: string, owner?: string}>}
 */
export async function fetchWalletFunds({
  owner,
  usdcMint,
  rpcUrl,
  fetchImpl,
  deriveAta = defaultDeriveAta,
} = {}) {
  if (!owner) return { ok: false, reason: 'no_wallet' };
  if (!usdcMint || !rpcUrl) return { ok: false, reason: 'not_configured' };
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) return { ok: false, reason: 'rpc_unavailable' };

  let usdcAta;
  try {
    usdcAta = await deriveAta(owner, usdcMint);
  } catch {
    return { ok: false, reason: 'bad_address' };
  }

  const [balanceRes, accountRes, tokenRes] = await Promise.all([
    rpcCall(doFetch, rpcUrl, 'getBalance', [owner, { commitment: 'confirmed' }]),
    rpcCall(doFetch, rpcUrl, 'getAccountInfo', [usdcAta, { encoding: 'base64', commitment: 'confirmed' }]),
    rpcCall(doFetch, rpcUrl, 'getTokenAccountBalance', [usdcAta, { commitment: 'confirmed' }]),
  ]);

  // Баланс SOL обязателен: без него судить о платёжеспособности нельзя.
  if (!balanceRes || balanceRes.error || balanceRes.result?.value == null) {
    return { ok: false, reason: 'rpc_unavailable' };
  }

  const usdcAtaExists = !!accountRes && !accountRes.error && !!accountRes.result?.value;
  const usdcRaw = usdcAtaExists && tokenRes && !tokenRes.error
    ? Number(tokenRes.result?.value?.amount || 0)
    : 0;

  return {
    ok: true,
    owner,
    usdcAta,
    solLamports: Number(balanceRes.result.value || 0),
    usdcAtaExists,
    usdcRaw: Number.isFinite(usdcRaw) ? usdcRaw : 0,
  };
}

/**
 * Чем можно заплатить и почему нельзя иначе.
 *
 * reason: ok | disabled | unknown | no_ata | low_balance | no_sol_for_fee
 * recommended — умный дефолт: USDC хватает → USDC; иначе хватает SOL → SOL;
 * не хватает нигде → null (обе кнопки активны, UI объясняет, чего не хватает).
 */
export function evaluatePaymentOptions({
  funds,
  usdcNeeded = 0,
  solNeeded = 0,
  currencies = ['USDC', 'SOL'],
} = {}) {
  const list = Array.isArray(currencies) && currencies.length ? currencies : ['USDC', 'SOL'];
  const usdcEnabled = list.includes('USDC');
  const solEnabled = list.includes('SOL');

  // Балансы неизвестны (RPC недоступен / кошелёк не подключён) — ничего не
  // запрещаем и ничего не советуем: пусть решает игрок, гейт симуляции остаётся.
  if (!funds || funds.ok !== true) {
    return {
      known: false,
      usdc: { available: usdcEnabled, reason: usdcEnabled ? 'unknown' : 'disabled', have: null, need: usdcNeeded },
      sol: { available: solEnabled, reason: solEnabled ? 'unknown' : 'disabled', have: null, need: solNeeded },
      recommended: null,
    };
  }

  const solHave = Number(funds.solLamports || 0);
  const usdcHave = Number(funds.usdcRaw || 0);
  const canPayFee = solHave >= FEE_BUFFER_LAMPORTS;

  let usdcReason = 'ok';
  if (!usdcEnabled) usdcReason = 'disabled';
  else if (!funds.usdcAtaExists) usdcReason = 'no_ata';
  else if (usdcNeeded > 0 && usdcHave < usdcNeeded) usdcReason = 'low_balance';
  else if (!canPayFee) usdcReason = 'no_sol_for_fee';

  let solReason = 'ok';
  if (!solEnabled) solReason = 'disabled';
  else if (solNeeded <= 0) solReason = 'unknown'; // курс ещё не загрузился
  else if (solHave < solNeeded + FEE_BUFFER_LAMPORTS) solReason = 'low_balance';

  const usdc = { available: usdcReason === 'ok', reason: usdcReason, have: usdcHave, need: usdcNeeded };
  const sol = {
    // Курс не приехал — не запрещаем кнопку, сумму досчитает сервер.
    available: solReason === 'ok' || solReason === 'unknown',
    reason: solReason,
    have: solHave,
    need: solNeeded,
  };

  let recommended = null;
  if (usdc.available) recommended = 'USDC';
  else if (sol.reason === 'ok') recommended = 'SOL';

  return { known: true, usdc, sol, recommended };
}

export function optionFor(options, currency) {
  if (!options) return null;
  return currency === 'SOL' ? options.sol : options.usdc;
}

/**
 * Итоговая валюта: выбор игрока важнее подсказки, но только если этой валютой
 * реально можно заплатить. Иначе — умный дефолт по балансам.
 */
export function pickSmartCurrency({ options, remembered, currencies = ['USDC', 'SOL'] } = {}) {
  const list = Array.isArray(currencies) && currencies.length ? currencies : ['USDC', 'SOL'];
  const allowed = (c) => !!c && list.includes(c);
  if (allowed(remembered)) {
    const opt = optionFor(options, remembered);
    if (!options || !options.known || !opt || opt.available) return remembered;
  }
  if (allowed(options?.recommended)) return options.recommended;
  if (allowed(remembered)) return remembered;
  return list[0];
}

export function loadRememberedCurrency() {
  try {
    const v = localStorage.getItem(CURRENCY_STORAGE_KEY);
    return v === 'SOL' || v === 'USDC' ? v : null;
  } catch { return null; }
}

export function saveRememberedCurrency(currency) {
  try {
    if (currency === 'SOL' || currency === 'USDC') {
      localStorage.setItem(CURRENCY_STORAGE_KEY, currency);
    }
  } catch { /* приватный режим — просто не запоминаем */ }
}
