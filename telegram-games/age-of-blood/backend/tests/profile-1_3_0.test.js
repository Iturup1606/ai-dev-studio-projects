const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { ACHIEVEMENTS } = require('../achievements');
const { TITLES } = require('../titles');

const LOCALES = path.join(__dirname, '..', '..', 'frontend', 'src', 'i18n', 'locales');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const load = (l) => import(pathToFileURL(path.join(LOCALES, `${l}.js`)).href).then((m) => m.default);

describe('1.3.0 localization — achievements & titles RU/EN/ZH', () => {
  it('every achievement id has a name in all three locales', async () => {
    for (const locale of ['ru', 'en', 'zh']) {
      const dict = await load(locale);
      const names = dict.profile?.achievements?.name || {};
      for (const a of ACHIEVEMENTS) {
        assert.ok(names[a.id], `${locale}.js is missing profile.achievements.name.${a.id}`);
      }
    }
  });

  it('every title id has a name in all three locales', async () => {
    for (const locale of ['ru', 'en', 'zh']) {
      const dict = await load(locale);
      const names = dict.profile?.titles?.name || {};
      for (const t of TITLES) {
        assert.ok(names[t.id], `${locale}.js is missing profile.titles.name.${t.id}`);
      }
    }
  });

  it('EN and ZH achievement/title names are not left in Russian', async () => {
    const CYR = /[Ѐ-ӿ]/;
    for (const locale of ['en', 'zh']) {
      const dict = await load(locale);
      const bag = { ...dict.profile?.achievements?.name, ...dict.profile?.titles?.name };
      const dirty = Object.entries(bag).filter(([, v]) => typeof v === 'string' && CYR.test(v));
      assert.equal(dirty.length, 0, `${locale}.js has Cyrillic names: ${dirty.map(([k]) => k).join(', ')}`);
    }
  });

  it('title/achievement name keys are identical across locales', async () => {
    const [ru, en, zh] = await Promise.all(['ru', 'en', 'zh'].map(load));
    const keys = (d, sec) => Object.keys(d.profile?.[sec]?.name || {}).sort();
    for (const sec of ['achievements', 'titles']) {
      assert.deepEqual(keys(en, sec), keys(ru, sec), `${sec}: en drifted from ru`);
      assert.deepEqual(keys(zh, sec), keys(ru, sec), `${sec}: zh drifted from ru`);
    }
  });
});

describe('1.3.0 avatar endpoint rule (source-guarded — needs the live Express app)', () => {
  const avatarRoute = SERVER.slice(SERVER.indexOf("app.post('/api/profile/avatar'"), SERVER.indexOf("app.post('/api/profile/avatar'") + 700);

  it('only an owned hero can be set as the avatar', () => {
    assert.match(avatarRoute, /const owned = \(user\.heroes \|\| \[\]\)\.some\(\(h\) => h\.templateId === templateId\)/);
    assert.match(avatarRoute, /if \(!owned\) return res\.status\(400\)/);
  });

  it('an empty templateId resets to the default avatar (no crash)', () => {
    assert.match(avatarRoute, /templateId == null \|\| templateId === ''/);
    assert.match(avatarRoute, /lordAvatarTemplateId = user\.heroes\?\.\[0\]\?\.templateId \|\| DEFAULT_LORD_AVATAR/);
  });

  it('the avatar choice is persisted (saveDataToDisk) and returned in publicState', () => {
    assert.match(avatarRoute, /user\.lordAvatarTemplateId = templateId/);
    assert.match(avatarRoute, /saveDataToDisk\(\)/);
    assert.match(SERVER, /avatarImage: user\.avatarImage \|\| null/, 'avatar surfaced in publicState for reload');
  });
});

describe('1.3.0 claim endpoint wiring', () => {
  it('achievement gold goes through the ledger, crystals credited once', () => {
    const claim = SERVER.slice(SERVER.indexOf("app.post('/api/achievements/claim'"), SERVER.indexOf("app.post('/api/achievements/claim'") + 1300);
    assert.match(claim, /actionType: 'achievement_reward'/);
    assert.match(claim, /user\.resources\.crystals = \(user\.resources\.crystals \|\| 0\) \+ reward\.crystals/);
    assert.match(claim, /saveDataToDisk\(\)/);
  });
});
