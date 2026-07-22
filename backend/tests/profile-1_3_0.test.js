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

describe('1.3.0 avatar endpoint rule (source-guarded — merged handler)', () => {
  const avatarRoute = SERVER.slice(SERVER.indexOf("app.post('/api/profile/avatar'"), SERVER.indexOf("app.post('/api/profile/avatar'") + 1600);
  const accounts = fs.readFileSync(path.join(__dirname, '..', 'auth', 'accounts.js'), 'utf8');

  it('there is exactly ONE /api/profile/avatar handler (no route collision)', () => {
    // The duplicate in accounts.js used to register first and shadow this one.
    assert.ok(!/app\.post\('\/api\/profile\/avatar'/.test(accounts), 'accounts.js must not re-register the route');
  });

  it('owned hero is set; a real hero you do not own → 403, an unknown id → 400', () => {
    assert.match(avatarRoute, /const owned = \(user\.heroes \|\| \[\]\)\.some\(\(h\) => h\.templateId === templateId\)/);
    assert.match(avatarRoute, /HERO_TEMPLATE_IDS\.has\(templateId\)/);
    assert.match(avatarRoute, /res\.status\(403\)\.json\(\{ error: [^,]+, code: 'HERO_NOT_OWNED' \}\)/);
    assert.match(avatarRoute, /res\.status\(400\)\.json\(\{ error: [^,]+, code: 'BAD_TEMPLATE' \}\)/);
  });

  it('re-selecting the current avatar is an idempotent no-op (200, not 400)', () => {
    assert.match(avatarRoute, /if \(user\.lordAvatarTemplateId === templateId\)/);
  });

  it('also accepts a custom data-URL image in the same endpoint', () => {
    assert.match(avatarRoute, /AVATAR_DATA_URL_RE\.test\(image\)/);
    assert.match(avatarRoute, /code: 'BAD_AVATAR_IMAGE'/);
  });

  it('empty templateId resets to default; choice persisted and surfaced for reload', () => {
    assert.match(avatarRoute, /templateId == null \|\| templateId === ''/);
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
