import { describe, it, expect } from 'vitest';
import ru from './ru';
import en from './en';
import zh from './zh';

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
