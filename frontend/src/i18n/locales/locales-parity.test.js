import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import ru from './ru';
import en from './en';
import zh from './zh';
import { I18nProvider, useI18n, detectDefaultLocale, LANG_STORAGE_KEY } from '../index.jsx';

// Релиз 1.4.9: ключи, добавленные по аудиту (сырой common.back в DmPanel,
// BUILDING_INFO из IsoTownMap, подтверждения трат 💎, ErrorBoundary, чип кошелька).
const NEW_KEYS = [
  'common.back',
  'hub.profile',
  'isoTown.info.button',
  'isoTown.info.castle',
  'isoTown.info.institute',
  'isoTown.info.altar',
  'isoTown.info.forge',
  'isoTown.info.shop',
  'isoTown.info.market',
  'isoTown.info.arena',
  'isoTown.info.sawmill',
  'isoTown.info.quarry',
  'isoTown.info.iron_mine',
  'isoTown.info.gold_mine',
  'confirm.resetExpertiseTitle',
  'confirm.resetExpertiseMsg',
  'confirm.resetExpertiseOk',
  'confirm.speedupTitle',
  'confirm.speedupMsg',
  'confirm.speedupOk',
  'quests.dailyGoalAria',
  'wallet.chipTitle',
  'wallet.chipConnectTitle',
  'wallet.chipLabel',
  'wallet.connectError',
  'errorBoundary.title',
  'errorBoundary.text',
  'errorBoundary.reload',
];

// Релиз 1.5.0: локализация AuthGate (экран входа), настроек профиля,
// Web3-панели (отключённый токен), пустого слота отряда.
const NEW_KEYS_1_5_0 = [
  'hub.slotEmpty',
  'web3.disabledTitle',
  'web3.disabledText',
  'web3.disabledNote',
  'web3.labelNetwork',
  'web3.labelToken',
  'web3.labelMint',
  'web3.claimReceived',
  'authGate.ariaSignIn',
  'authGate.sessionRevoked',
  'authGate.accountNotFound',
  'authGate.authRequired',
  'authGate.errEmailRequired',
  'authGate.errEmailInvalid',
  'authGate.errPasswordRequired',
  'authGate.errPasswordMin',
  'authGate.errVerifyFirst',
  'authGate.errDisposable',
  'authGate.errEmailTaken',
  'authGate.errInvalidCredentials',
  'authGate.errGeneric',
  'authGate.errUnexpected',
  'authGate.errCodeFormat',
  'authGate.errCodeExpiredResend',
  'authGate.errTooManyResend',
  'authGate.errCodeIncorrect',
  'authGate.errCodeVerifyFailed',
  'authGate.errCodeExpiredRequest',
  'authGate.errTooManyRequest',
  'authGate.errResendWait',
  'authGate.errResendFailed',
  'authGate.noticeCodeSent',
  'authGate.noticeNewCode',
  'authGate.noticeResetSent',
  'authGate.leadCodeSentTo',
  'authGate.leadVerifyB',
  'authGate.leadResetB',
  'authGate.labelResetCode',
  'authGate.labelNewPassword',
  'authGate.phNewPassword',
  'authGate.saving',
  'authGate.setNewPassword',
  'authGate.resendCooldown',
  'authGate.resendCode',
  'authGate.backToLogin',
  'authGate.labelVerifyCode',
  'authGate.verifying',
  'authGate.verify',
  'authGate.leadRegister',
  'authGate.leadLogin',
  'authGate.labelEmail',
  'authGate.labelPassword',
  'authGate.phPassword',
  'authGate.ariaShowPassword',
  'authGate.ariaHidePassword',
  'authGate.rememberMe',
  'authGate.busyRegister',
  'authGate.busyLogin',
  'authGate.register',
  'authGate.login',
  'authGate.forgotPassword',
  'authGate.hintHaveAccount',
  'authGate.hintNewPlayer',
  'authGate.playAsGuest',
  'authGate.guestBusy',
  'authGate.guestHint',
  'profileSettings.avatarAlt',
  'profileSettings.picture',
  'profileSettings.pictureHint',
  'profileSettings.uploading',
  'profileSettings.uploadImage',
  'profileSettings.email',
  'profileSettings.saving',
  'profileSettings.save',
  'profileSettings.changePassword',
  'profileSettings.phCurrentPassword',
  'profileSettings.phNewPassword',
  'profileSettings.sound',
  'profileSettings.soundHint',
  'profileSettings.on',
  'profileSettings.off',
  'profileSettings.errEmailInvalid',
  'profileSettings.emailSaved',
  'profileSettings.errEmailSave',
  'profileSettings.errCurrentPasswordRequired',
  'profileSettings.errPasswordMin',
  'profileSettings.errPasswordSame',
  'profileSettings.passwordUpdated',
  'profileSettings.errPasswordCurrent',
  'profileSettings.errPasswordSave',
  'profileSettings.errImageType',
  'profileSettings.errImageLarge',
  'profileSettings.avatarUpdated',
  'profileSettings.errAvatarUpload',
];

function getNested(obj, path) {
  return path.split('.').reduce((acc, part) => (acc && acc[part] != null ? acc[part] : undefined), obj);
}

describe('locales · ключи аудита 1.4.9 есть во всех трёх локалях', () => {
  for (const [name, messages] of [['ru', ru], ['en', en], ['zh', zh]]) {
    it(`${name}: все новые ключи заполнены непустыми строками`, () => {
      for (const key of NEW_KEYS) {
        const value = getNested(messages, key);
        expect(typeof value, `${name}:${key}`).toBe('string');
        expect(value.length, `${name}:${key}`).toBeGreaterThan(0);
      }
    });
  }

  it('isoTown.info покрывает все здания карты города', () => {
    const ids = ['castle', 'institute', 'altar', 'forge', 'shop', 'market', 'arena', 'sawmill', 'quarry', 'iron_mine', 'gold_mine'];
    for (const messages of [ru, en, zh]) {
      for (const id of ids) {
        expect(typeof messages.isoTown.info[id], id).toBe('string');
      }
    }
  });
});

describe('locales · ключи 1.5.0 (AuthGate, настройки профиля, Web3) есть во всех трёх локалях', () => {
  for (const [name, messages] of [['ru', ru], ['en', en], ['zh', zh]]) {
    it(`${name}: все новые ключи заполнены непустыми строками`, () => {
      for (const key of NEW_KEYS_1_5_0) {
        const value = getNested(messages, key);
        expect(typeof value, `${name}:${key}`).toBe('string');
        expect(value.length, `${name}:${key}`).toBeGreaterThan(0);
      }
    });
  }

  it('en и zh не содержат кириллицы в новых ключах', () => {
    for (const messages of [en, zh]) {
      for (const key of NEW_KEYS_1_5_0) {
        expect(getNested(messages, key), key).not.toMatch(/[А-Яа-яЁё]/);
      }
    }
  });
});

function TProbe({ k, params }) {
  const { t } = useI18n();
  return React.createElement('span', { 'data-testid': 't-probe' }, t(k, params));
}

describe('i18n · фолбэк t() — английский, а не русский', () => {
  afterEach(() => { localStorage.clear(); });

  it('промах ключа в текущей локали (zh) резолвится из en', () => {
    // Временно удаляем ключ из zh, чтобы смоделировать пробел перевода.
    const backup = zh.authGate.verify;
    delete zh.authGate.verify;
    try {
      render(
        React.createElement(
          I18nProvider,
          { initialLocale: 'zh' },
          React.createElement(TProbe, { k: 'authGate.verify' })
        )
      );
      expect(screen.getByTestId('t-probe').textContent).toBe(en.authGate.verify);
      expect(screen.getByTestId('t-probe').textContent).not.toBe(ru.authGate.verify);
    } finally {
      zh.authGate.verify = backup;
    }
  });

  it('совсем неизвестный ключ возвращается как есть', () => {
    render(
      React.createElement(
        I18nProvider,
        { initialLocale: 'en' },
        React.createElement(TProbe, { k: 'no.such.key.exists' })
      )
    );
    expect(screen.getByTestId('t-probe').textContent).toBe('no.such.key.exists');
  });
});

describe('detectDefaultLocale — дефолт английский', () => {
  afterEach(() => { localStorage.clear(); });

  it('fr/пусто/неизвестный код → en', () => {
    expect(detectDefaultLocale('fr')).toBe('en');
    expect(detectDefaultLocale('')).toBe('en');
    expect(detectDefaultLocale(undefined)).toBe('en');
  });

  it('zh и zh-* → zh, ru и ru-* → ru, en и en-* → en', () => {
    expect(detectDefaultLocale('zh')).toBe('zh');
    expect(detectDefaultLocale('zh-TW')).toBe('zh');
    expect(detectDefaultLocale('ru')).toBe('ru');
    expect(detectDefaultLocale('ru-RU')).toBe('ru');
    expect(detectDefaultLocale('en')).toBe('en');
    expect(detectDefaultLocale('en-US')).toBe('en');
  });

  it('сохранённый выбор пользователя важнее кода Telegram', () => {
    localStorage.setItem(LANG_STORAGE_KEY, 'ru');
    expect(detectDefaultLocale('en')).toBe('ru');
    localStorage.setItem(LANG_STORAGE_KEY, 'zh');
    expect(detectDefaultLocale('ru')).toBe('zh');
  });
});

describe('locales · ru без непереведённых английских строк', () => {
  it('loading, web3 и founder_pack переведены', () => {
    expect(ru.loading.checkingSession).not.toBe('Loading your realm…');
    expect(ru.loading.version).not.toBe('Update {version}');
    expect(ru.loading.version).toContain('{version}');
    expect(ru.web3.claim).toContain('{symbol}');
    expect(ru.web3.claim).not.toMatch(/^Claim/);
    expect(ru.web3.claimShort).not.toBe('Claim');
    expect(ru.shop.products.founder_pack.name).not.toBe('Founder Pack');
  });
});

// Строгий паритет множеств ключей ru = en = zh (1.6.0): дыра zh на 93 ключа
// закрыта, тест не даёт ей расти дальше. При расхождении выводит списки ключей.
function flattenKeys(obj, prefix = '', out = []) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) flattenKeys(value, path, out);
    else out.push(path);
  }
  return out;
}

function parityDiffReport(baseName, base, otherName, other) {
  const missing = [...base].filter((k) => !other.has(k));
  const extra = [...other].filter((k) => !base.has(k));
  if (!missing.length && !extra.length) return '';
  const lines = [`Локаль ${otherName} расходится с ${baseName}:`];
  if (missing.length) lines.push(`  нет ключей (${missing.length}):\n    ${missing.join('\n    ')}`);
  if (extra.length) lines.push(`  лишние ключи (${extra.length}):\n    ${extra.join('\n    ')}`);
  return lines.join('\n');
}

describe('locales · строгий паритет множеств ключей ru = en = zh', () => {
  const sets = { ru: new Set(flattenKeys(ru)), en: new Set(flattenKeys(en)), zh: new Set(flattenKeys(zh)) };

  it('en содержит ровно те же ключи, что ru', () => {
    const report = parityDiffReport('ru', sets.ru, 'en', sets.en);
    expect(report, report).toBe('');
  });

  it('zh содержит ровно те же ключи, что ru', () => {
    const report = parityDiffReport('ru', sets.ru, 'zh', sets.zh);
    expect(report, report).toBe('');
  });
});
