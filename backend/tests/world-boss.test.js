// Мировой босс (1.9.2) — событие вместо «босса дня».
//
// Проверяем то, на чём такое событие ломается: окна, общий запас HP, накопление
// личного урона за трое суток окон, одноразовость порогов и рейтинга, переход
// рамки чемпиона. Награды события идут мимо дневных лимитов, поэтому «ровно один
// раз» здесь не косметика, а защита экономики.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const wb = require('../world-boss');

const DAY = '2026-07-30';
const at = (h, m = 0) => Date.parse(`${DAY}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);

describe('окно события (одно на сутки, 2.0.22)', () => {
  it('одно окно на весь день, начинается в 00:00 UTC', () => {
    const windows = wb.windowsForDay(at(0));
    assert.equal(windows.length, 1);
    assert.equal(windows[0].end - windows[0].start, wb.WINDOW_MS);
    assert.equal(new Date(windows[0].start).getUTCHours(), 0);
    assert.equal(wb.WINDOW_MS, 24 * 60 * 60 * 1000, 'окно длится сутки');
  });

  it('босс доступен в любой час суток', () => {
    for (const h of [0, 6, 12, 18, 23]) {
      const s = wb.windowState(at(h, 30));
      assert.ok(s.active, `в ${h}:30 UTC босс должен быть доступен`);
      assert.ok(s.msLeft > 0);
    }
  });
});

describe('общий запас HP и личный урон', () => {
  it('урон всех игроков снимается с общего запаса, личный копится отдельно', () => {
    const state = wb.emptyState(at(6), 0);
    wb.applyDamage(state, 'u1', 1000, at(6, 5));
    wb.applyDamage(state, 'u2', 2500, at(6, 6));
    wb.applyDamage(state, 'u1', 500, at(12, 5)); // тот же день, позже
    assert.equal(state.maxHp - state.hp, 4000, 'общий запас уменьшился на суммарный урон');
    assert.equal(state.damage.u1, 1500, 'личный урон копится за сутки');
    assert.equal(state.best.u1, 1000, 'лучший удар — максимум, а не последний');
  });

  // ИЗМЕНЕНИЕ ПОВЕДЕНИЯ (02.08): раньше засчитывался только урон, реально снятый
  // с босса, — ударивший на 999 999 по остатку в 300 получал в свой счёт 300.
  // Обрезка била по личному прогрессу и рейтингу, притом что награды за
  // добивание в игре нет вообще. Теперь клампится ТОЛЬКО общий запас.
  it('запас не уходит ниже нуля, но личный урон засчитывается ПОЛНОСТЬЮ', () => {
    const state = wb.emptyState(at(6));
    state.hp = 300;
    const dealt = wb.applyDamage(state, 'u1', 999999, at(6, 5));
    assert.equal(dealt, 999999, 'игроку записан весь нанесённый урон');
    assert.equal(state.damage.u1, 999999);
    assert.equal(state.hp, 0, 'запас босса не уходит в минус');
  });

  it('3 атаки в день, лимит держится весь день (2.0.22)', () => {
    const state = wb.emptyState(at(0), 0);
    for (let i = 0; i < wb.ATTACKS_PER_WINDOW; i += 1) {
      assert.ok(wb.spendAttack(state, 'u1', at(6, 10)), `атака ${i + 1} должна пройти`);
    }
    assert.equal(wb.spendAttack(state, 'u1', at(18, 20)), false, 'сверх дневного лимита атаковать нельзя');
    assert.equal(wb.attacksLeft(state, 'u1', at(23)), 0, 'лимит держится до конца дня');
  });

  it('покупная попытка добавляет к дневному лимиту (макс +2)', () => {
    const state = wb.emptyState(at(0), 0);
    assert.equal(wb.attackCap(state, 'u1'), wb.ATTACKS_PER_WINDOW);
    assert.ok(wb.grantPurchasedAttack(state, 'u1'));
    assert.ok(wb.grantPurchasedAttack(state, 'u1'));
    assert.equal(wb.grantPurchasedAttack(state, 'u1'), false, 'больше 2 попыток купить нельзя');
    assert.equal(wb.attackCap(state, 'u1'), wb.ATTACKS_PER_WINDOW + wb.PURCHASABLE_ATTACKS);
    assert.equal(wb.attacksLeft(state, 'u1', at(12)), wb.ATTACKS_PER_WINDOW + 2);
  });
});

describe('пороги личного урона', () => {
  const norm = wb.worldBossDailyNorm(1000);

  it('норма считается от мощи отряда, а не от абсолютного урона', () => {
    // 1.9.83: норма растёт ПО КРИВОЙ урона (мощь^1.52), а не линейно. Линейная
    // давала слабому 184% своей нормы, а киту 550% — шкала «от своей нормы»
    // была честной только на словах. Держим СВОЙСТВО, а не число: норма растёт
    // быстрее линейной и никогда не ноль.
    assert.ok(norm > 0);
    assert.ok(
      wb.worldBossDailyNorm(2000) / wb.worldBossDailyNorm(1000) > 2,
      'вдвое сильнее отряд — норма должна вырасти БОЛЬШЕ чем вдвое',
    );
    assert.ok(wb.worldBossDailyNorm(0) >= 1, 'без отряда норма не должна быть нулём (деление на ноль)');
  });

  it('норма одинаково достижима для слабых и сильных', () => {
    // Урон по боссу растёт как мощь^1.52 (замер на боевом движке). Если норма
    // растёт так же, то отношение «урон / норма» не зависит от силы отряда.
    const dmg = (p) => 0.0812 * p ** 1.52; // подгонка под замеренные суточные итоги
    const reach = (p) => dmg(p) / wb.worldBossDailyNorm(p);
    const values = [17_052, 45_472, 99_470, 142_100].map(reach);
    const spread = Math.max(...values) / Math.min(...values);
    assert.ok(spread < 1.15, `запас нормы гуляет в ${spread.toFixed(2)} раза — должен быть ровным`);
  });

  it('порог открывается по проценту нормы и берётся один раз', () => {
    const state = wb.emptyState(at(6), 0);
    wb.applyDamage(state, 'u1', norm * 0.3, at(6, 5));
    const pending = wb.pendingMilestones(state, 'u1', norm);
    assert.deepEqual(pending.map((m) => m.pct), [10, 25], 'открыты пороги 10 и 25');

    for (const m of pending) assert.ok(wb.markMilestoneClaimed(state, 'u1', m.pct));
    assert.deepEqual(wb.pendingMilestones(state, 'u1', norm), [], 'повторно те же пороги не выдаются');
    assert.equal(wb.markMilestoneClaimed(state, 'u1', 10), false, 'журнал не даёт пометить дважды');
  });

  it('сотый порог даёт осколки — событийную валюту', () => {
    const last = wb.MILESTONES[wb.MILESTONES.length - 1];
    assert.equal(last.pct, 100);
    assert.ok(last.shards > 0, 'на 100% должны падать осколки мирового босса');
  });
});

describe('суточный рейтинг', () => {
  it('закрывается один раз и фиксирует места по урону', () => {
    const state = wb.emptyState(at(6), 0);
    wb.applyDamage(state, 'u1', 100, at(6, 5));
    wb.applyDamage(state, 'u2', 500, at(6, 6));
    wb.applyDamage(state, 'u3', 300, at(6, 7));

    wb.closeRanking(state, at(19));
    assert.deepEqual(state.ranking.map((r) => r.userId), ['u2', 'u3', 'u1']);
    assert.equal(state.championId, 'u2');

    // Второй вызов ничего не меняет — иначе после рестарта сервера рейтинг
    // пересчитался бы и награды выдались повторно.
    wb.applyDamage(state, 'u1', 10_000, at(19, 5));
    wb.closeRanking(state, at(19, 6));
    assert.deepEqual(state.ranking.map((r) => r.userId), ['u2', 'u3', 'u1'], 'закрытый рейтинг не пересчитывается');
  });

  it('награда по месту: 1/2/3 и хвост', () => {
    assert.equal(wb.rankRewardFor(1).crystals, 300);
    assert.equal(wb.rankRewardFor(2).crystals, 200);
    assert.equal(wb.rankRewardFor(3).crystals, 100);
    assert.ok(wb.rankRewardFor(7).shards > wb.rankRewardFor(30).shards);
    assert.ok(wb.rankRewardFor(500).shards > 0, 'участники без места тоже получают осколки');
    // 2.0.21: рамка чемпиона убрана — она держалась лишь до следующего
    // рейтинга, и «награда на сутки» читалась как насмешка.
    assert.equal(wb.rankRewardFor(1).frame, undefined, 'рамка вернулась в награды');
  });

  it('место в рейтинге даёт ресурсы лестницей до 50 000 у хвоста', () => {
    // ТЗ владельца: первое место — два миллиона одним заходом, то есть по
    // 500 000 каждого из четырёх ресурсов, дальше вниз по местам.
    const res = (rank) => wb.rankRewardFor(rank).res || 0;
    assert.equal(res(1), 500_000, 'первое место — 500к каждого (2 млн всего)');
    assert.equal(res(2), 400_000);
    assert.equal(res(3), 300_000);
    assert.equal(res(10), 200_000);
    assert.equal(res(20), 150_000);
    assert.equal(res(30), 100_000);
    assert.equal(res(31), 50_000, 'все остальные участники');
    assert.equal(res(5000), 50_000);
    // Лестница обязана убывать: место выше не может платить меньше.
    const ranks = [1, 2, 3, 10, 20, 30, 31];
    for (let i = 1; i < ranks.length; i += 1) {
      assert.ok(res(ranks[i - 1]) > res(ranks[i]), `место ${ranks[i]} платит не меньше, чем ${ranks[i - 1]}`);
    }
  });

  it('три окна не создают три рейтинговые выплаты', () => {
    // Ровно та ошибка, от которой предостерегает спека: 900 алмазов за день.
    const state = wb.emptyState(at(6), 0);
    wb.applyDamage(state, 'u1', 100, at(6, 5));
    for (const t of [at(7, 1), at(13, 1), at(19, 1)]) wb.closeRanking(state, t);
    assert.equal(state.closed, true);
    assert.equal(state.ranking.length, 1);
  });
});

describe('смена суток', () => {
  it('новый день — новый босс, старые сутки закрываются и остаются доступными', () => {
    const world = {};
    wb.ensureWorldBossState(world, at(6, 30));
    wb.applyDamage(world.current, 'u1', 1234, at(6, 31));
    const firstBoss = world.current.bossId;

    const tomorrow = at(6, 30) + 86400000;
    wb.ensureWorldBossState(world, tomorrow);
    assert.equal(world.previous.closed, true, 'вчерашние сутки закрыты');
    assert.equal(world.previous.damage.u1, 1234, 'вчерашний урон сохранён для выдачи наград');
    assert.equal(world.current.damage.u1, undefined, 'новый день начинается с нуля');
    assert.notEqual(world.current.date, world.previous.date);
    assert.equal(world.championId, 'u1', 'чемпион вчерашних суток запомнен');
    assert.ok(firstBoss);
  });

  it('внутри суток состояние не пересоздаётся', () => {
    const world = {};
    wb.ensureWorldBossState(world, at(6, 30));
    wb.applyDamage(world.current, 'u1', 50, at(6, 31));
    wb.ensureWorldBossState(world, at(13, 0));
    assert.equal(world.current.damage.u1, 50, 'урон не должен обнуляться между окнами');
  });
});

describe('публичное состояние для клиента', () => {
  it('отдаёт всё, что нужно экрану, и не течёт чужими данными', () => {
    const world = {};
    wb.ensureWorldBossState(world, at(6, 30));
    wb.applyDamage(world.current, 'u1', 5000, at(6, 31));
    wb.applyDamage(world.current, 'u2', 9000, at(6, 32));
    const view = wb.publicWorldBoss(world, 'u1', at(6, 33), { teamPower: 100 });

    assert.ok(view.boss.id && view.boss.art && view.boss.stance);
    assert.equal(view.window.active, true);
    assert.equal(view.window.attacksLeft, wb.ATTACKS_PER_WINDOW);
    assert.equal(view.personal.damage, 5000);
    assert.equal(view.personal.best, 5000);
    assert.equal(view.personal.rank, 2, 'место считается по общему урону');
    assert.equal(view.personal.participants, 2);
    assert.equal(view.milestones.length, wb.MILESTONES.length);
    assert.ok(view.hpPct > 0 && view.hpPct <= 100);
  });

  it('в рейтинге видно имя лорда, а не внутренний id аккаунта', () => {
    // Именно то, что утекало наружу до 1.9.3: строки рейтинга несли userId, и
    // игрок видел чужой guest_1000xxxx.
    const world = {};
    wb.ensureWorldBossState(world, at(6, 30));
    wb.applyDamage(world.current, 'guest_10000001', 5000, at(6, 31));
    wb.applyDamage(world.current, 'guest_10000002', 9000, at(6, 32));
    const names = { guest_10000001: 'Вархан', guest_10000002: 'Морвелла' };
    const view = wb.publicWorldBoss(world, 'guest_10000001', at(6, 33), {
      teamPower: 100,
      nameOf: (id) => names[id] || null,
    });

    assert.deepEqual(view.ranking.top.map((r) => r.name), ['Морвелла', 'Вархан']);
    assert.deepEqual(view.ranking.top.map((r) => r.isMe), [false, true], 'своя строка помечена флагом');
    const raw = JSON.stringify(view.ranking.top);
    assert.ok(!raw.includes('guest_'), `id аккаунта не должен попадать в ответ: ${raw}`);
  });

  it('без резолвера имён строка не ломается — клиент подставит «Лорд»', () => {
    const world = {};
    wb.ensureWorldBossState(world, at(6, 30));
    wb.applyDamage(world.current, 'u1', 10, at(6, 31));
    const view = wb.publicWorldBoss(world, 'u2', at(6, 33), { teamPower: 100 });
    assert.equal(view.ranking.top[0].name, null);
    assert.equal(view.ranking.top[0].isMe, false);
  });
});

describe('проводка роутов', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');

  it('атака идёт через идемпотентную обёртку', () => {
    assert.match(SRC, /withIdempotentResult\(/);
  });

  it('награды события не проходят через дневной кап алмазов', () => {
    // Ищем ВЫЗОВ, а не упоминание: в комментарии он назван намеренно.
    assert.ok(!/capRewardCrystals\s*\(/.test(SRC), 'награды мирового босса выдаются вне дневных лимитов');
  });

  it('порог помечается журналом до выдачи', () => {
    // 1.9.19: порядок тот же, но отметка теперь ещё и УЕЗЖАЕТ В KV до выдачи —
    // markMilestoneClaimed → saveWorld() → начисление. Раньше журнал жил только
    // в памяти инстанса до конца запроса.
    const idx = SRC.indexOf('const taken = pending.filter');
    assert.ok(idx > 0, 'не найдена отметка порогов в журнале');
    const block = SRC.slice(idx, idx + 600);
    const mark = block.indexOf('markMilestoneClaimed');
    const persist = block.indexOf('await saveWorld()');
    const grant = block.indexOf('granted.gold');
    assert.ok(mark < persist && persist < grant,
      'сначала отметка, потом её запись в KV, и только потом выдача — иначе двойной клик задвоит награду');
  });

  it('рамка чемпиона больше не выдаётся за место', () => {
    // 2.0.21 (решение владельца): косметика жила до следующего рейтинга и
    // исчезала. Вместо неё место платит ресурсами — их у игрока не отнимут.
    assert.doesNotMatch(SRC, /temporaryCosmetics/, 'временная рамка вернулась в выдачу');
  });

  it('ресурсы за место идут через леджер, а не прямой записью', () => {
    // Тот же урок, что и с наградами событий: выдача мимо леджера не попадает
    // ни в отчёты, ни в поле зрения анти-чита.
    assert.match(SRC, /actionType: 'world_boss_rank'/);
    assert.match(SRC, /gold: rankRes, wood: rankRes, stone: rankRes, iron: rankRes/);
  });
});
