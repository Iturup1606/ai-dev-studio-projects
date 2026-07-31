// 1.9.12: контракт против рецидива фишинг-эвристики.
// Экран кошелька НЕ должен содержать полей ввода (парольных или любых
// текстовых): автоматика кошельков (Phantom/ChainPatrol) флагает связку
// «поле ввода + connect wallet + переводы на фиксированный адрес» как
// drainer-паттерн. Привязка email+пароля живёт в профиле (AccountUpgrade).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const walletTabSrc = readFileSync(join(process.cwd(), 'src/tabs/WalletTab.jsx'), 'utf8');

describe('WalletTab — ни одного поля ввода (anti-phishing контракт)', () => {
  it('нет password-инпутов', () => {
    expect(walletTabSrc).not.toMatch(/type=["']password["']/);
  });

  it('нет текстовых инпутов вообще (включая скрытые формы)', () => {
    expect(walletTabSrc).not.toMatch(/<input[\s>]/i);
    expect(walletTabSrc).not.toMatch(/<textarea[\s>]/i);
  });

  it('AccountUpgrade не импортируется и не рендерится', () => {
    expect(walletTabSrc).not.toMatch(/AccountUpgrade/);
  });
});
