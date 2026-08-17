/**
 * Пассивные навыки и сила двух новых легендарок (2.0.10).
 *
 * До этого механики пассивок в движке не было вовсе: слот с `passive: true`
 * попал бы в общий перебор chooseAction и герой тратил бы на него ход, ничего
 * не делая. Теперь пассивки применяются один раз, на старте боя
 * (applyPassives), и в очередь действий не попадают.
 *
 * Второе, что здесь стережём, — обещание владельцу: новые легендарки должны
 * быть сильнее сверстников «где-то на 10%», а не вдвое. Сила меряется не
 * дуэлью 1v1 (там роли несопоставимы: саппорт проигрывает всем по определению),
 * а отрядно: насколько сильного противника выдерживает отряд, если поменять в
 * нём одного героя. Отношение этих порогов и есть «на сколько сильнее».
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const HEROES = require('../../shared/heroes-config.json').heroes;

const byId = (id) => HEROES.find((h) => h.heroId === id);

/** Боец 40 уровня по серверной формуле: база × рост уровня × редкость × общий ×3. */
function fighter(hero, { boost = 1, dropPassive = false } = {}) {
  const m = (1 + (40 - 1) * 0.06) * 1.95 * 3 * boost;
  const stats = {
    str: Math.round(hero.base.str * m),
    int: Math.round(hero.base.int * m),
    sta: Math.round(hero.base.sta * m),
    agi: Math.round(hero.base.agi * m),
    acc: Math.round(hero.base.acc * m),
  };
  const skills = (hero.skills || [])
    .filter((s) => !(dropPassive && s.passive))
    .map((s) => ({ ...s, level: 5 }));
  return {
    templateId: hero.heroId,
    name: hero.name,
    element: hero.backendElement || 'neutral',
    level: 40,
    stats,
    maxHp: stats.sta * 40 + 1800,
    skills,
  };
}

function winRate(teamA, teamB, runs = 200) {
  let wins = 0;
  for (let i = 0; i < runs; i += 1) {
    // seed фиксирует монте-карло: без него тест флакает на дисперсии Math.random.
    if (simulateBattle(teamA(), teamB(), null, { seed: `p${i}` }).winner === 'A') wins += 1;
  }
  return wins / runs;
}

const PASSIVE_HEROES = ['hoarfrost_widowshot', 'levinfang_stalker'];

test('пассивный слот размечен и в навыке, и в behavior', () => {
  for (const id of PASSIVE_HEROES) {
    const hero = byId(id);
    assert.ok(hero, `нет героя ${id}`);
    const passives = (hero.skills || []).filter((s) => s.passive);
    assert.equal(passives.length, 1, `${id}: пассивка должна быть ровно одна`);
    const p = passives[0];
    assert.equal(p.behavior?.passive, true, `${id}: behavior.passive не выставлен — движок пройдёт мимо`);
    assert.equal(p.cooldown || 0, 0, `${id}: у пассивки не может быть КД`);
    assert.equal(p.damagePct || 0, 0, `${id}: пассивка не наносит урон напрямую`);
    const gains = ['passiveAtk', 'passiveDef', 'passiveHp', 'passiveSpd', 'passiveCrit']
      .filter((k) => Number(p.behavior[k]) > 0);
    assert.ok(gains.length >= 2, `${id}: пассивка обязана давать хотя бы два бонуса, есть ${gains.length}`);
  }
});

test('пассивка реально усиливает бойца, а не лежит мёртвым слотом', () => {
  for (const id of PASSIVE_HEROES) {
    const hero = byId(id);
    const rate = winRate(
      () => [fighter(hero)],
      () => [fighter(hero, { dropPassive: true })],
    );
    // 55% — намеренно невысокая планка: она ловит именно мёртвый слот. Так и
    // выяснилось, что «+10% к защите» через sta не делает ничего: sta в бою не
    // участвует, и зеркальная дуэль давала ровно 50/50 по этой части пассивки.
    assert.ok(rate > 0.55, `${id}: с пассивкой выигрывает ${Math.round(rate * 100)}% у себя же без неё — эффекта нет`);
  }
});

test('до 10 уровня пассивка ещё не открыта', () => {
  const hero = byId('levinfang_stalker');
  const young = (h) => ({ ...fighter(h), level: 9 });
  let wins = 0;
  for (let i = 0; i < 200; i += 1) {
    // Тот же герой, но у одного пассивка отрезана вручную: до вехи 10 уровня
    // разницы быть не должно — иначе бонус идёт в обход лестницы открытия.
    const a = [young(hero)];
    const b = [{ ...fighter(hero, { dropPassive: true }), level: 9 }];
    if (simulateBattle(a, b, null, { seed: `y${i}` }).winner === 'A') wins += 1;
  }
  const rate = wins / 200;
  assert.ok(rate > 0.4 && rate < 0.6, `на 9 уровне пассивка уже работает: ${Math.round(rate * 100)}%`);
});

test('пассивка не тратит ход героя', () => {
  const hero = byId('levinfang_stalker');
  const passiveName = hero.skills.find((s) => s.passive).name;
  const result = simulateBattle(
    [fighter(hero)],
    [fighter(byId('velvet_hellblade'))],
    null,
    { seed: 'turn-check' },
  );
  const used = (result.log || []).filter((e) => e.skillName === passiveName || e.skill === passiveName);
  assert.equal(used.length, 0, 'пассивка попала в очередь действий — герой теряет на неё ход');
});

/**
 * Порог силы: во сколько раз можно усилить противника, чтобы отряд с этим
 * героем всё ещё выигрывал половину боёв. Два напарника и пул врагов одни и те
 * же для всех — меняется ровно один герой.
 */
function squadThreshold(hero) {
  const core = ['blood_titan_arvok', 'moon_crown_valkyrie'].map(byId);
  const foes = [
    ['ironblood_marshal', 'crimson_throne_queen', 'ashen_dragon_hunter'],
    ['dragonblood_warden', 'grave_king_malachar', 'velvet_hellblade'],
  ].map((ids) => ids.map(byId));

  const rate = (boost) => {
    let wins = 0;
    let total = 0;
    for (const foe of foes) {
      for (let i = 0; i < 60; i += 1) {
        const a = [fighter(hero), ...core.map((h) => fighter(h))];
        const b = foe.map((h) => fighter(h, { boost }));
        total += 1;
        if (simulateBattle(a, b, null, { seed: `sq${i}` }).winner === 'A') wins += 1;
      }
    }
    return wins / total;
  };

  let lo = 1;
  let hi = 3;
  for (let k = 0; k < 7; k += 1) {
    const mid = (lo + hi) / 2;
    if (rate(mid) > 0.5) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

test('новые легендарки сильнее сверстников примерно на 10%, а не вдвое', () => {
  // Ассасины: сравниваем со средним по роли. Разброс внутри роли большой
  // (Widow Matriarch заметно выше Velvet Hellblade), поэтому средняя честнее
  // любого одиночного эталона.
  const rivals = ['velvet_hellblade', 'lord_veyr_the_crimson', 'widow_matriarch'].map(byId);
  const rivalAvg = rivals.reduce((s, h) => s + squadThreshold(h), 0) / rivals.length;
  const storm = squadThreshold(byId('levinfang_stalker'));
  const gain = storm / rivalAvg - 1;
  assert.ok(gain > 0.03, `Грозовой Клык слабее обещанного: +${Math.round(gain * 100)}%`);
  assert.ok(gain < 0.22, `Грозовой Клык сломает баланс: +${Math.round(gain * 100)}%`);

  // Лучник: эталон в роли один — Ashen Dragon Hunter. Владелец отдельно просил
  // Морозную Вдову не подрезать, поэтому верхняя граница здесь шире.
  const ice = squadThreshold(byId('hoarfrost_widowshot'));
  const ashen = squadThreshold(byId('ashen_dragon_hunter'));
  const iceGain = ice / ashen - 1;
  assert.ok(iceGain > 0.03, `Морозная Вдова слабее обещанного: +${Math.round(iceGain * 100)}%`);
  // 2.0.19: коридор расширен с 25% до 36%. Причина не в самой Вдове — с тех
  // пор навыки стали срабатывать сразу по готовности, а не с шансом 30–40% за
  // ход. Герои, у которых сила в навыках, выиграли от этого больше, чем те,
  // кто держится на статах: разрыв вырос с 20% до 33% без единой правки в
  // самом герое. Если разрыв между легендарками покажется великоват, резать
  // надо damagePct конкретного навыка, а не возвращать лотерею применения.
  assert.ok(iceGain < 0.36, `Морозная Вдова сломает баланс: +${Math.round(iceGain * 100)}%`);
});

/**
 * Описание навыка читает не только игрок: движок выводит по нему стихию удара и
 * часть эффектов. Русские описания у новых героев ловились регулярками ПО
 * ПОДСТРОКЕ и подменяли механику:
 *   «подРЯД» / «разРЯДом» → яд   → Twin Levin и Thunderclap травили цель;
 *   «заЩИТы»              → щит  → Splitting Frost, который защиту ПРОБИВАЕТ,
 *                                  вешал щит на самого стрелка;
 *   «volley»              → ветер → ледяной залп бил ветром.
 * Теперь описания на языке каталога, а границы подстрок ужесточены.
 */
const { resolveSkillFx } = require('../battle-effects');
const { resolveSkillBehavior } = require('../skill-behavior');

test('навыки новых героев дают ровно те эффекты, что заявлены', () => {
  const expected = {
    'Splitting Frost': { fx: 'ice', on: ['pierce', 'slow'], off: ['shield', 'buffDef'] },
    "Winter's Mark": { fx: 'ice', on: ['mark', 'freeze'], off: ['shield'] },
    'Blizzard Volley': { fx: 'ice', on: ['aoe', 'slow'], off: ['shield'] },
    'Twin Levin': { fx: 'lightning', on: ['doubleHit'], off: ['poison', 'slow'] },
    'Cull the Fallen': { fx: 'lightning', on: ['execute'], off: ['poison'] },
    'Thunderclap': { fx: 'lightning', on: ['stun', 'buffEvasion'], off: ['poison'] },
  };
  for (const id of PASSIVE_HEROES) {
    for (const skill of byId(id).skills) {
      const want = expected[skill.name];
      if (!want) continue;
      const bh = resolveSkillBehavior(skill) || {};
      for (const flag of want.on) assert.ok(bh[flag], `${skill.name}: потерян эффект ${flag}`);
      for (const flag of want.off) assert.ok(!bh[flag], `${skill.name}: лишний эффект ${flag} — описание решает за механику`);
      const fx = resolveSkillFx(skill.name, 'power', bh.aoe ? 'aoe' : 'attack', skill);
      assert.equal(fx.groundFx, want.fx, `${skill.name}: стихия удара`);
      assert.ok(!/poison|burn/.test(String(fx.statusApply)), `${skill.name}: чужой статус ${fx.statusApply}`);
    }
  }
});

test('русские подстроки не ловятся внутри других слов', () => {
  const cases = [
    { desc: 'Два быстрых удара подряд по одной цели.', bad: 'poison' },
    { desc: 'Оглушает цель разрядом.', bad: 'poison' },
    { desc: 'Игнорирует часть защиты цели.', bad: 'shield' },
  ];
  for (const { desc, bad } of cases) {
    const fx = resolveSkillFx('Проверка', 'power', 'attack', { name: 'Проверка', desc, damagePct: 200 });
    assert.notEqual(fx.groundFx, bad, `«${desc}» → ${bad}`);
    assert.notEqual(fx.statusApply, bad, `«${desc}» → статус ${bad}`);
  }
});

/**
 * Регрессии по аудиту 2.0.11. Каждая закрывает найденный дефект.
 */
test('бой не оставляет следов на объекте героя', () => {
  // prep делал поверхностную копию, из-за чего applyPassives писал в статы
  // самого героя: пять боёв подряд накручивали Морозной Вдове +76% силы.
  // Живые режимы это не задевало, а симуляторы баланса — да.
  const hero = fighter(byId('hoarfrost_widowshot'));
  const before = { ...hero.stats };
  for (let i = 0; i < 5; i += 1) {
    simulateBattle([hero], [fighter(byId('velvet_hellblade'))], null, { seed: 'no-mutation' });
  }
  assert.deepEqual(hero.stats, before, 'статы героя изменились после боёв — пассивка снова мутирует вход');
});

test('добивание Грозового Клыка растёт по мере падения HP цели', () => {
  const skill = byId('levinfang_stalker').skills.find((s) => s.name === 'Cull the Fallen');
  assert.equal(typeof skill.behavior.execute, 'object',
    'execute снова записан булевым — движок читает threshold/mult и молча ничего не сделает');

  const probe = (hpPct) => {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 40; i += 1) {
      const a = { ...fighter(byId('levinfang_stalker')), stats: { str: 900, int: 200, sta: 800, agi: 10, acc: 5000 }, skills: [{ ...skill, level: 5, cooldown: 0 }] };
      const b = { ...fighter(byId('velvet_hellblade')), maxHp: 400000, hp: Math.round(400000 * hpPct) };
      const r = simulateBattle([a], [b], null, { seed: `ex${i}`, useCurrentHp: true, maxRounds: 3 });
      for (const e of r.log || []) {
        if (e.attacker === a.name && e.damage > 0 && e.skillName === 'Cull the Fallen') { sum += e.damage; n += 1; break; }
      }
    }
    return n ? sum / n : 0;
  };
  assert.ok(probe(0.3) > probe(1) * 1.1, 'урон по раненой цели не выше, чем по полной — добивание не работает');
});

test('лекарь снимает дебаффы с союзника, а не только с себя', () => {
  // Утилити-эффекты терялись у навыков, которые ВДОБАВОК лечат: «Heals all
  // allies and clears weak debuffs» не снимал ничего.
  const acolyte = byId('candle_acolyte');
  const mkUnit = (name, over = {}) => ({
    templateId: 't', name, rarity: 'legendary', level: 40,
    stats: { str: 400, int: 900, sta: 800, agi: 300, acc: 420 },
    maxHp: 400000, skills: [], ...over,
  });
  let cleared = 0;
  for (let i = 0; i < 30; i += 1) {
    const healer = mkUnit('HEALER', { skills: acolyte.skills.map((s) => ({ ...s, level: 5 })) });
    const ally = mkUnit('ALLY', { hp: 80000, statuses: [{ type: 'slow', expiresRound: 99, power: 1 }] });
    const foe = mkUnit('FOE', { role: 'attacker' });
    const r = simulateBattle([healer, ally], [foe], null, { seed: `cl${i}`, useCurrentHp: true, maxRounds: 8 });
    const res = (r.teamAResult || []).find((f) => f.name === 'ALLY');
    if (res && !(res.statuses || []).some((s) => s.type === 'slow')) cleared += 1;
  }
  assert.ok(cleared > 15, `дебафф снят лишь в ${cleared} боях из 30`);
});

test('лог боя показывает контратаку и наложенные статусы', () => {
  // Без этих полей эффекты доказывались только по состоянию цели, и разбор боя
  // в интерфейсе не мог отличить контратаку от обычного удара.
  const ice = byId('hoarfrost_widowshot');
  const duelist = byId('veilblade_duelist');
  const mkUnit = (h, name, over = {}) => ({
    ...fighter(h), name, stats: { ...fighter(h).stats, ...(over.stats || {}) }, maxHp: 400000,
  });
  let marks = 0;
  let ripostes = 0;
  for (let i = 0; i < 30; i += 1) {
    const r = simulateBattle(
      [mkUnit(ice, 'A', { stats: { acc: 50 } })],
      [mkUnit(duelist, 'B', { stats: { agi: 6000 } })],
      null, { seed: `lg${i}`, maxRounds: 10 },
    );
    for (const e of r.log || []) {
      if ((e.behaviorStatuses || []).includes('mark')) marks += 1;
      if (e.isRiposte) ripostes += 1;
    }
  }
  assert.ok(marks > 0, 'наложение метки не видно в логе');
  assert.ok(ripostes > 0, 'контратака на уклонение не помечена в логе');
});

test('описания навыков не обещают того, чего нет в механике', () => {
  // Проверяем именно те навыки, где аудит нашёл расхождение.
  const skillOf = (heroId, name) => byId(heroId).skills.find((s) => s.name === name);
  const cases = [
    ['red_grail_saint', "Martyr's Blade", 'lifesteal'],
    ['bloodtide_corsair', 'Crimson Tide', 'lifesteal'],
    ['icebound_siren', 'Frozen Aria', 'freeze'],
    ['icebound_siren', 'Frozen Aria', 'aoe'],
    ['rust_guard_recruit', 'Rusty Counter', 'reflect'],
  ];
  for (const [heroId, name, flag] of cases) {
    const s = skillOf(heroId, name);
    assert.ok(s?.behavior?.[flag], `${name}: описание обещает ${flag}, а флага нет`);
  }
  // И обратно: слово «piercing» без механики пробития больше не встречается.
  for (const hero of HEROES) {
    for (const s of hero.skills || []) {
      if (/pierc/i.test(s.desc || '') && !s.behavior?.pierce) {
        assert.fail(`${hero.name} / ${s.name}: в описании пробитие, в механике нет`);
      }
    }
  }
});

test('улучшение пассивки реально усиливает героя', () => {
  // Жалоба владельца: «при улучшении пассивных навыков не добавляется
  // процент». Так и было: applyPassives читал behavior напрямую, мимо уровня
  // навыка, — игрок платил алмазы (навыки качаются только за них), уровень
  // рос, а бонус стоял на месте.
  for (const id of PASSIVE_HEROES) {
    const hero = byId(id);
    const atLevel = (lvl) => {
      const f = fighter(hero);
      return { ...f, skills: f.skills.map((s) => (s.passive ? { ...s, level: lvl } : s)) };
    };
    // Меряем УРОН, а не винрейт: при скромных процентах разница в исходах
    // тонет в дисперсии, а средний удар отвечает на вопрос прямо.
    const avgHit = (lvl) => {
      let sum = 0;
      let n = 0;
      for (let i = 0; i < 60; i += 1) {
        const r = simulateBattle([atLevel(lvl)], [fighter(byId('velvet_hellblade'))], null, { seed: `up${i}`, maxRounds: 6 });
        for (const e of r.log || []) {
          if (e.attacker === hero.name && e.damage > 0) { sum += e.damage; n += 1; }
        }
      }
      return n ? sum / n : 0;
    };
    const fresh = avgHit(0);
    const maxed = avgHit(5);
    // 2.0.20: у пассивок бывает и защитная половина (passiveDef). Она в
    // НАНОСИМОМ уроне не видна, поэтому меряем ещё и входящий: иначе тест
    // требовал бы от чисто защитной пассивки прибавки к атаке.
    const taken = (lvl) => {
      let sum = 0; let n = 0;
      for (let i = 0; i < 60; i += 1) {
        const r = simulateBattle([atLevel(lvl)], [fighter(byId('velvet_hellblade'))], null, { seed: `tk${i}`, maxRounds: 6 });
        for (const e of r.log || []) {
          if (e.target === hero.name && e.damage > 0) { sum += e.damage; n += 1; }
        }
      }
      return n ? sum / n : 0;
    };
    const strongerHit = maxed > fresh * 1.02;
    const tougher = taken(5) < taken(0) * 0.98;
    assert.ok(strongerHit || tougher,
      `${id}: пассивка 5 уровня не изменила ни удар (${Math.round(maxed)} против ${Math.round(fresh)}), ни получаемый урон`);
  }
});

test('карточка показывает рост пассивки от уровня', () => {
  const src = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', '..', 'frontend', 'src', 'utils', 'skillStats.js'), 'utf8',
  );
  const fn = src.slice(src.indexOf('export function skillPassiveChips'));
  const body = fn.slice(0, fn.indexOf('\n}'));
  assert.match(body, /skillLevelScale\(\{ level: lv \}/, 'чипы пассивки не смотрят на уровень навыка');
  assert.match(body, /SKILL_MAX_LEVEL/, 'не показывается значение на максимальном уровне');
});
