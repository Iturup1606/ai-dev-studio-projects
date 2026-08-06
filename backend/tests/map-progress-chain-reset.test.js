// Сброс прогресса второй и третьей карт (1.9.71).
//
// Жалоба владельца на #10000172: игрок зашёл на «Пепелище», замков на этапах
// не было, и он сразу дрался с десятым. Ворота целы — сервер пускает строго по
// mapProgress, значит в профиле стояло «карта пройдена». Наследие эпохи, когда
// карты были одной цепочкой и ключи mapProgress означали другое.
//
// Решение владельца: обнулить вторую и третью карты всем, первую не трогать.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  ensureMapProgress, resetChainEraMapProgress, MAP_PROGRESS_RESET_FLAG,
} = require('../token-events');
const { validateMapSelection } = require('../battle-context');

function legacyUser(mapProgress) {
  return { heroes: [{ level: 30 }], mapProgress: { ...mapProgress } };
}

describe('сброс прогресса карт эпохи цепочки', () => {
  it('вторая и третья карты обнуляются, первая остаётся', () => {
    const user = legacyUser({ forest: 7, desert: 9, winter: 4 });
    ensureMapProgress(user);
    assert.deepEqual(user.mapProgress, { forest: 7, desert: 0, winter: 0 });
  });

  it('после сброса десятый этап снова заперт, а первый открыт', () => {
    const user = legacyUser({ forest: 9, desert: 9, winter: 9 });
    ensureMapProgress(user);
    assert.equal(validateMapSelection(user, 1, 9).code, 'MAP_STAGE_LOCKED');
    assert.equal(validateMapSelection(user, 1, 0).ok, true);
  });

  it('сброс одноразовый — новый прогресс не откатывается', () => {
    const user = legacyUser({ forest: 0, desert: 9, winter: 0 });
    ensureMapProgress(user);
    user.mapProgress.desert = 3; // игрок прошёл три этапа заново
    ensureMapProgress(user);
    assert.equal(user.mapProgress.desert, 3, 'повторная загрузка профиля не должна откатывать прогресс');
  });

  it('флаг ставится даже там, где сбрасывать было нечего', () => {
    const user = legacyUser({ forest: 2, desert: 0, winter: 0 });
    assert.equal(resetChainEraMapProgress(user), false, 'менять нечего');
    assert.equal(user[MAP_PROGRESS_RESET_FLAG], true, 'но второй раз заходить сюда не нужно');
  });

  it('новому профилю сбрасывать нечего — флаг сразу проставлен', () => {
    const user = { heroes: [] };
    ensureMapProgress(user);
    assert.deepEqual(user.mapProgress, { forest: 0, desert: 0, winter: 0 });
    assert.equal(user[MAP_PROGRESS_RESET_FLAG], true);
  });

  it('легаси-минусы приводятся к нулю до сброса и не ломают его', () => {
    const user = legacyUser({ forest: 5, desert: -1, winter: -1 });
    ensureMapProgress(user);
    assert.deepEqual(user.mapProgress, { forest: 5, desert: 0, winter: 0 });
  });

  it('прогресс первой карты переживает сброс — её нумерация не менялась', () => {
    const user = legacyUser({ forest: 9, desert: 9, winter: 9 });
    ensureMapProgress(user);
    assert.equal(user.mapProgress.forest, 9);
    assert.equal(validateMapSelection(user, 0, 9).ok, true, 'десятый этап леса остаётся доступным');
  });
});
