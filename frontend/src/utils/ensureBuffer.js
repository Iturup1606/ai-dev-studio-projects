/**
 * Ленивый Buffer-полифилл для Solana-библиотек.
 *
 * @solana/web3.js и @solana/spl-token ждут Node-глобаль `Buffer` в браузере
 * (сериализация транзакций, PublicKey.toBuffer, base64). Раньше полифилл
 * (~30 КБ) статически грузился в main.jsx и тянулся в main-чанк, хотя нужен
 * только на пути реальной оплаты/кошелька. Теперь подтягиваем его тем же
 * динамическим import-паттерном, что и сами Solana-модули, — строго ПЕРЕД
 * первым `import('@solana/...')`, иначе web3.js упадёт на отсутствующем глобале.
 */
let bufferPromise = null;

export function ensureBufferPolyfill() {
  if (globalThis.Buffer) return Promise.resolve();
  if (!bufferPromise) {
    bufferPromise = import('buffer').then((m) => {
      globalThis.Buffer ??= m.Buffer;
    });
  }
  return bufferPromise;
}
