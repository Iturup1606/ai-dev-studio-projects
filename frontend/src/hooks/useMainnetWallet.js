import { useWallet } from '../context/WalletContext';

/**
 * Backward-compatible shim over the shared WalletProvider. All wallet state now
 * lives in ONE React context (see context/WalletContext.jsx), so the shop and the
 * Solana Wallet page share the same connection. Preserves the old
 * useMainnetWallet() API (handleConnect / handleDisconnect) for existing callers.
 */
export function useMainnetWallet() {
  const w = useWallet();
  return {
    ...w,
    handleConnect: w.connect,
    handleDisconnect: w.disconnect,
  };
}
