// Шкала дневной активности (1.9.16) — надбавка к семи ежедневкам во вкладке
// «События». Награда выдаётся один раз за порог: пакет прямо требует
// «идемпотентную выдачу с журналом полученных этапов».
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const activity = require('../daily-activity');
const { ensureDailyQuests } = require('../daily-quests');

const freshDq = () => ensureDailyQuests({});

describe('очки активности', () => {
  it('копятся за забранные задания и упираются в 100', () => {
    const dq = freshDq();
    for (let i = 0; i < 7; i += 1) activity.addActivityPoints(dq);
    assert.equal(dq.activity, activity.MAX_ACTIVITY_POINTS, 'семь заданий закрывают шкалу');
    activity.addActivityPoints(dq);
    assert.equal(dq.activity, activity.MAX_ACTIVITY_POINTS, 'выше максимума не растёт');
  });

  it('семи заданий хватает ровно на все пять порогов', () => {
    const dq = freshDq();
    for (let i = 0; i < 7; i += 1) activity.addActivityPoints(dq);
    const view = activity.publicActivity(dq);
    assert.equal(view.milestones.filter((m) => m.reached).length, activity.ACTIVITY_MILESTONES.length);
  });

  it('шкала сбрасывается вместе с ежедневками — новый день, новые очки', () => {
    const user = { dailyQuests: { date: '2020-01-01', progress: {}, claimed: [], activity: 100, activityClaimed: [20, 40] } };
    const dq = ensureDailyQuests(user);
    const view = activity.publicActivity(dq);
    assert.equal(view.points, 0);
    assert.deepEqual(view.milestones.filter((m) => m.claimed), []);
  });
});

describe('выдача порогов', () => {
  it('порог нельзя забрать, пока очков не хватает', () => {
    const dq = freshDq();
    activity.addActivityPoints(dq); // 15 очков
    assert.equal(activity.markActivityClaimed(dq, 20), false);
  });

  it('журнал не даёт забрать порог дважды', () => {
    const dq = freshDq();
    for (let i = 0; i < 2; i += 1) activity.addActivityPoints(dq); // 30
    assert.equal(activity.markActivityClaimed(dq, 20), true);
    assert.equal(activity.markActivityClaimed(dq, 20), false, 'повтор запроса не выдаёт награду снова');
    assert.deepEqual(dq.activityClaimed, [20]);
  });

  it('неизвестный порог отклоняется', () => {
    const dq = freshDq();
    for (let i = 0; i < 7; i += 1) activity.addActivityPoints(dq);
    assert.equal(activity.markActivityClaimed(dq, 33), false);
    assert.equal(activity.milestoneFor(33), null);
  });

  it('пороги идут по возрастанию и заканчиваются золотым сундуком', () => {
    const points = activity.ACTIVITY_MILESTONES.map((m) => m.points);
    assert.deepEqual(points, [...points].sort((a, b) => a - b));
    assert.equal(points[points.length - 1], activity.MAX_ACTIVITY_POINTS);
    assert.equal(activity.ACTIVITY_MILESTONES[activity.ACTIVITY_MILESTONES.length - 1].chest, 'gold');
    // Три вида сундуков — ровно как в пакете ассетов.
    assert.deepEqual([...new Set(activity.ACTIVITY_MILESTONES.map((m) => m.chest))], ['bronze', 'silver', 'gold']);
  });

  it('в наградах нет новой валюты — только существующие ресурсы игры', () => {
    const allowed = new Set(['gold', 'wood', 'stone', 'iron', 'crystals', 'summonCards', 'heroDust']);
    for (const m of activity.ACTIVITY_MILESTONES) {
      for (const key of Object.keys(m.reward)) {
        assert.ok(allowed.has(key), `неожиданная валюта в пороге ${m.points}: ${key}`);
      }
    }
  });
});

describe('проводка роута', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'routes', 'quests.js'), 'utf8');

  it('порог помечается журналом ДО начисления награды', () => {
    const idx = SRC.indexOf("app.post('/api/quests/activity/claim'");
    const block = SRC.slice(idx, idx + 2000);
    assert.ok(block.indexOf('markActivityClaimed') < block.indexOf('applyResourceChange'),
      'иначе двойной клик выдаст награду дважды');
  });

  it('очки начисляются за ЗАБРАННОЕ задание, а не за прогресс', () => {
    const idx = SRC.indexOf('dq.claimed.push(questId);');
    const block = SRC.slice(idx, idx + 400);
    assert.match(block, /addActivityPoints/);
  });

  it('шкала уходит клиенту в общем состоянии', () => {
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(server, /dailyActivity: publicActivity\(ensureDailyQuests\(user\)\)/);
  });
});
