// Акция «Бесплатный сброс навыков и экспертизы» (free-skill-reset.js):
// точный полный возврат, счётчик 3→0 на игрока без ухода в минус,
// PROMO_ENDED после окна, ленивая инициализация, не-задетость level/stars/gear,
// персистентность сброса (перечитка из хранилища).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Изоляция локального сейва ДО загрузки storage (AOB_LOCAL_DATA_FILE читается
// модулем один раз при require).
const TMP_DATA = path.join(os.tmpdir(), `aob-test-free-reset-${process.pid}.json`);
process.env.AOB_LOCAL_DATA_FILE = TMP_DATA;
const storage = require('../storage');
const freeSkillReset = require('../free-skill-reset');
const { defaultStatLevels } = require('../hero-stats');
const { upgradeCostFor } = require('../hero-stats');
const { skillUpgradeCost } = require('../economy');

function mkUser() {
  return { id: 'promo_test_user', resources: { crystals: 1000 } };
}

function mkHero({ skillLevels = [3, 2, 0, 0], spent = 500, statLevels = null, expertise = null } = {}) {
  return {
    uid: 'hero_1',
    templateId: 'ba_dawnguard',
    level: 40,
    stars: 3,
    gear: { weapon: 'eq_1', ring: 'eq_2' },
    skills: skillLevels.map((level, i) => ({ slot: i + 1, level })),
    skillCrystalsSpent: spent,
    statLevels: statLevels || { ...defaultStatLevels(), attack: 5, health: 3 },
    expertise: expertise || undefined,
  };
}

test.after(() => { try { fs.unlinkSync(TMP_DATA); } catch { /* ok */ } });

test('сброс обнуляет навыки+экспертизу и возвращает РОВНО вложенное (100%)', () => {
  const user = mkUser();
  // Записанное уплаченное берём СОГЛАСОВАННЫМ с уровнями навыков героя
  // (3 и 2 уровня по таблице цен). Произвольное число ниже минимально
  // возможной цены этих уровней подхватывает пол возврата в hero-reset:
  // он существует ровно затем, чтобы обрывочная запись не резала выплату
  // (жалоба «обещают 75%, отдают втрое меньше»).
  const spent = (() => {
    let sum = 0;
    for (let l = 0; l < 3; l += 1) sum += skillUpgradeCost(l, 'crystals');
    for (let l = 0; l < 2; l += 1) sum += skillUpgradeCost(l, 'crystals');
    return sum;
  })();
  const hero = mkHero({ spent, statLevels: { ...defaultStatLevels(), attack: 4, health: 2 } });
  const before = { level: hero.level, stars: hero.stars, gear: { ...hero.gear } };

  const expectedStats = (() => {
    let sum = 0;
    for (let l = 1; l < 4; l += 1) sum += upgradeCostFor('attack', l).crystals;
    for (let l = 1; l < 2; l += 1) sum += upgradeCostFor('health', l).crystals;
    return sum;
  })();

  const res = freeSkillReset.apply(user, hero);
  assert.equal(res.ok, true);
  assert.equal(res.refund.crystals, spent + expectedStats, 'возврат = spent навыков + точная цена экспертизы');
  assert.ok(hero.skills.every((s) => s.level === 0), 'навыки обнулены');
  assert.equal(hero.skillCrystalsSpent, 0, 'spent закрыт (карусель невозможна)');
  assert.deepEqual(hero.statLevels, defaultStatLevels(), 'экспертиза к базе');
  // Не задето: уровни, звёзды, шмот
  assert.equal(hero.level, before.level);
  assert.equal(hero.stars, before.stars);
  assert.deepEqual(hero.gear, before.gear);
  assert.equal(res.left, 2, '3 → 2');
});

test('счётчик на ИГРОКА: 3→0, 4-й запрещён, в минус не уходит', () => {
  const user = mkUser();
  const results = [];
  for (let i = 0; i < 4; i += 1) {
    const hero = mkHero();
    results.push(freeSkillReset.apply(user, hero));
  }
  assert.deepEqual(results.map((r) => r.ok), [true, true, true, false]);
  assert.equal(results[3].body.code, 'FREE_RESETS_EXHAUSTED');
  assert.ok(user.promoFreeSkillReset.left >= 0, 'счётчик не ушёл в минус');
  // Попытка на пустом герое не списывается (свежий игрок, полный лимит).
  const freshUser = mkUser();
  const again = freeSkillReset.apply(freshUser, mkHero({ skillLevels: [0, 0, 0, 0], spent: 0, statLevels: defaultStatLevels() }));
  assert.equal(again.ok, false);
  assert.equal(again.body.code, 'NOTHING_TO_RESET');
  assert.equal(freshUser.promoFreeSkillReset.left, 3, 'попытка на пустом герое не списана');
});

test('после окна акции — PROMO_ENDED, попытка не списывается', () => {
  const user = mkUser();
  const hero = mkHero();
  const afterEnd = freeSkillReset.DEFAULT_ENDS_AT + 1000;
  const res = freeSkillReset.apply(user, hero, afterEnd);
  assert.equal(res.ok, false);
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'PROMO_ENDED');
  assert.ok(hero.skills.some((s) => s.level > 0), 'навыки не тронуты');
  // До конца окна в том же профиле — работает.
  const before2 = freeSkillReset.apply(user, mkHero(), freeSkillReset.DEFAULT_ENDS_AT - 1000);
  assert.equal(before2.ok, true);
});

test('ленивая инициализация: старый профиль и чужой promoId → свежие 3 попытки', () => {
  const user = mkUser(); // поля нет вообще
  const p1 = freeSkillReset.promoPublicState(user);
  assert.equal(p1.left, 3);
  assert.equal(p1.promoId, undefined);
  assert.equal(p1.id, freeSkillReset.PROMO_ID);

  const user2 = mkUser();
  user2.promoFreeSkillReset = { promoId: 'old-promo-2025', left: 0 };
  const p2 = freeSkillReset.promoPublicState(user2);
  assert.equal(p2.left, 3, 'чужой promoId → новый комплект попыток');
});

test('легаси-герой без skillCrystalsSpent: возврат по формуле, expertise обнуляется', () => {
  const user = mkUser();
  const hero = mkHero({ spent: 0, expertise: { attack: 4 } });
  const res = freeSkillReset.apply(user, hero);
  assert.equal(res.ok, true);
  assert.ok(res.refund.crystals > 0, 'формульный возврат за навыки > 0');
  assert.equal(hero.expertise.attack, 0, 'легаси-экспертиза обнулена — не воскреснет при заливке');
});

test('персистентность: сброс переживает перечитку профиля из хранилища', async () => {
  const user = mkUser();
  const hero = mkHero({ spent: 640 });
  user.heroes = [hero];
  const res = freeSkillReset.apply(user, hero);
  assert.equal(res.ok, true);
  user.resources.crystals += res.refund.crystals; // как сделал бы роут через applyResourceChange

  await storage.saveGameData({ users: { [user.id]: user }, guilds: null, gameSecurity: null });
  const data = await storage.loadGameData();
  const fresh = data && data.users && data.users[user.id];
  assert.ok(fresh, 'профиль перечитан из хранилища');
  const h = fresh.heroes[0];
  assert.ok(h.skills.every((s) => s.level === 0), 'обнулённые навыки сохранились');
  assert.deepEqual(h.statLevels, defaultStatLevels(), 'базовая экспертиза сохранилась');
  assert.equal(h.skillCrystalsSpent, 0);
  assert.equal(fresh.promoFreeSkillReset.left, 2, 'счётчик сохранился');
  assert.equal(fresh.promoFreeSkillReset.promoId, freeSkillReset.PROMO_ID);
  assert.equal(fresh.resources.crystals, 1000 + res.refund.crystals, 'алмазы на месте');
});
