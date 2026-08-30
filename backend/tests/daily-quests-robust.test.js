// Устойчивость daily-quests: повреждённая запись в KV не должна ронять
// основное действие (крафт/бой) в окне между выдачей награды и сохранением.
// До фикса: dailyQuests того же дня без progress/claimed → TypeError в
// questProgress и publicDailyQuests; returningQuestProgress без try/catch
// тоже пробрасывал исключение.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { ensureDailyQuests, questProgress, publicDailyQuests } = require('../daily-quests');

const TODAY = new Date().toISOString().slice(0, 10);

describe('повреждённая запись dailyQuests', () => {
  it('запись того же дня без progress/claimed не роняет questProgress и publicState', () => {
    const user = { dailyQuests: { date: TODAY } }; // битая: нет progress и claimed
    assert.doesNotThrow(() => questProgress(user, 'crafts'));
    assert.equal(user.dailyQuests.progress.crafts, 1, 'прогресс засчитан после восстановления полей');
    assert.doesNotThrow(() => publicDailyQuests(user));
    const pub = publicDailyQuests(user);
    assert.ok(Array.isArray(pub) && pub.length > 0);
  });

  it('мусор вместо progress/claimed заменяется валидными полями', () => {
    const user = { dailyQuests: { date: TODAY, progress: 'junk', claimed: 'junk' } };
    questProgress(user, 'battles', 2);
    assert.equal(user.dailyQuests.progress.battles, 2);
    assert.ok(Array.isArray(user.dailyQuests.claimed));
  });

  it('свежая запись по-прежнему создаётся по дате', () => {
    const user = {};
    const dq = ensureDailyQuests(user);
    assert.equal(dq.date, TODAY);
    assert.deepEqual(dq.progress, {});
    assert.deepEqual(dq.claimed, []);
  });
});
