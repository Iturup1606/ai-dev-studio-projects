// Срыв оплаты должен объясняться игроку, а не уходить в фолбэк «проверьте
// баланс и сеть». Самый частый кейс беты: у покупателя нет USDC-аккаунта (ATA),
// симуляция падает с InvalidAccountData — это отдельный код + рабочая
// альтернатива (SOL), а не «транзакция не прошла проверку».
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { mapSimulationError, SIM_ERROR } = require('../shop-routes');

/** Ответ simulateTransaction: value.err + логи программы. */
function simValue(err, logs = []) {
  return { err, logs };
}

describe('mapSimulationError — код + текст + альтернатива', () => {
  it('USDC без token-аккаунта: InvalidAccountData → BUYER_USDC_ATA_MISSING + SOL', () => {
    const value = simValue(
      { InstructionError: [0, 'InvalidAccountData'] },
      ['Program TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA invoke [1]', 'Program log: Error: InvalidAccountData'],
    );
    const r = mapSimulationError(value, 'USDC');
    assert.equal(r.code, SIM_ERROR.BUYER_USDC_ATA_MISSING);
    assert.equal(r.alternative, 'SOL');
    assert.match(r.error, /USDC-аккаунта/);
    assert.match(r.error, /SOL/);
    // Тупикового фолбэка тут больше нет.
    assert.doesNotMatch(r.error, /проверьте баланс и сеть/i);
  });

  it('USDC с пустым/недостаточным балансом → INSUFFICIENT_USDC + SOL', () => {
    const r = mapSimulationError(simValue({ InstructionError: [0, { Custom: 1 }] }, ['Program log: Error: insufficient funds']), 'USDC');
    assert.equal(r.code, SIM_ERROR.INSUFFICIENT_USDC);
    assert.equal(r.alternative, 'SOL');
    assert.match(r.error, /Недостаточно USDC/);
    assert.match(r.error, /SOL/);
  });

  it('нет лампортов на комиссию → INSUFFICIENT_SOL (альтернативы нет)', () => {
    const r = mapSimulationError(simValue('AccountNotFound', []), 'USDC');
    assert.equal(r.code, SIM_ERROR.INSUFFICIENT_SOL);
    assert.equal(r.alternative, null);
    assert.match(r.error, /Недостаточно SOL/);

    const r2 = mapSimulationError(simValue({ InstructionError: [0, 'Custom'] }, ['Transfer: insufficient lamports 100, need 5000']), 'SOL');
    assert.equal(r2.code, SIM_ERROR.INSUFFICIENT_SOL);
  });

  it('SOL с недостаточным балансом → INSUFFICIENT_SOL, а не USDC-текст', () => {
    const r = mapSimulationError(simValue({ InstructionError: [0, { Custom: 1 }] }, ['Program log: Error: insufficient funds']), 'SOL');
    assert.equal(r.code, SIM_ERROR.INSUFFICIENT_SOL);
    assert.equal(r.alternative, null);
    assert.doesNotMatch(r.error, /USDC/);
  });

  it('InvalidAccountData в SOL-платеже не выдаётся за отсутствие ATA', () => {
    const r = mapSimulationError(simValue({ InstructionError: [0, 'InvalidAccountData'] }, ['Program log: Error: InvalidAccountData']), 'SOL');
    assert.equal(r.code, SIM_ERROR.SIMULATION_FAILED);
    assert.equal(r.alternative, null);
  });

  it('устаревший blockhash → BLOCKHASH_STALE', () => {
    const r = mapSimulationError(simValue('BlockhashNotFound', []), 'USDC');
    assert.equal(r.code, SIM_ERROR.BLOCKHASH_STALE);
  });

  it('неизвестная ошибка → SIMULATION_FAILED с общим текстом', () => {
    const r = mapSimulationError(simValue({ InstructionError: [1, { Custom: 42 }] }, ['Program log: something else']), 'USDC');
    assert.equal(r.code, SIM_ERROR.SIMULATION_FAILED);
    assert.equal(r.alternative, null);
  });
});
