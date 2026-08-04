import { formatSol, formatUsdc, FEE_BUFFER_LAMPORTS } from './walletFunds';

/**
 * Человеческий текст «почему платёж не пройдёт» + подсказка альтернативной
 * валюты. Вынесено из RealShopPanel: те же сообщения нужны лимит-офферу, где
 * валюта была захардкожена на USDC и игрок с балансом в SOL упирался в общий
 * отказ без объяснения.
 *
 * @returns {{ text: string, alternative: 'USDC'|'SOL'|null }}
 */
export function payProblemText(t, { currency, options, usdcNeed, solNeed, serverError, serverCode, serverAlternative }) {
  const usdcOpt = options?.usdc;
  const solOpt = options?.sol;
  const solNeedStr = formatSol(solNeed + FEE_BUFFER_LAMPORTS);
  const usdcNeedStr = formatUsdc(usdcNeed);
  const known = !!options?.known;

  // Не хватает ни там, ни там — одно честное сообщение вместо двух подряд.
  if (known && !usdcOpt?.available && solOpt?.reason === 'low_balance') {
    return { text: t('shop.pay.errNothing', { usdc: usdcNeedStr, sol: solNeedStr }), alternative: null };
  }

  const reason = currency === 'SOL' ? solOpt?.reason : usdcOpt?.reason;
  const code = serverCode || null;
  if (reason === 'no_ata' || code === 'BUYER_USDC_ATA_MISSING') {
    return { text: t('shop.pay.errNoAta', { sol: solNeedStr }), alternative: 'SOL' };
  }
  if (currency === 'USDC' && (reason === 'low_balance' || code === 'INSUFFICIENT_USDC')) {
    return {
      text: t('shop.pay.errLowUsdc', {
        have: known ? formatUsdc(usdcOpt?.have) : '—',
        need: usdcNeedStr,
        sol: solNeedStr,
      }),
      alternative: 'SOL',
    };
  }
  if (currency === 'USDC' && reason === 'no_sol_for_fee') {
    return {
      text: t('shop.pay.errNoSolForFee', { need: formatSol(FEE_BUFFER_LAMPORTS) }),
      alternative: null,
    };
  }
  if (currency === 'SOL' && (reason === 'low_balance' || code === 'INSUFFICIENT_SOL')) {
    return {
      text: t('shop.pay.errLowSol', {
        have: known ? formatSol(solOpt?.have) : '—',
        need: solNeedStr,
      }),
      alternative: usdcOpt?.available ? 'USDC' : null,
    };
  }
  // Прочее (в том числе несвязанные ошибки симуляции) — текст сервера как есть.
  return { text: serverError || t('shop.pay.errNothing', { usdc: usdcNeedStr, sol: solNeedStr }), alternative: serverAlternative || null };
}
