// Держатель состояния мирового босса (1.9.18).
//
// Замер на проде после сквозного чтения: две ОДНОВРЕМЕННЫЕ атаки — в KV доехала
// только одна (общий урон вырос на 12 284 из 23 725, урон второго игрока так и
// остался нулём через 30 секунд). Причина не в слиянии, а в подмене ссылки:
// обработчик берёт state = ref.current ДО боя, а фоновое обновление успевает
// подставить новый объект, пока бой считается. Урон уходил в осиротевшую копию.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorldBossRef } = require('../world-boss-ref');

const day = (damage = {}) => ({
  current: { date: '2026-07-31', maxHp: 1000, hp: 1000, damage: { ...damage }, best: {}, attacks: {} },
  previous: null,
  championId: null,
});

test('свежие данные приходят из KV', async () => {
  const holder = createWorldBossRef({ refreshState: async () => day({ other: 500 }) });
  await holder.refresh();
  assert.equal(holder.get().current.damage.other, 500);
});

test('репро: урон, нанесённый во время обновления, не теряется', async () => {
  const holder = createWorldBossRef({ refreshState: async () => day({ other: 500 }) });
  holder.set(day());

  // Обработчик атаки взял ссылку на состояние ДО боя…
  const state = holder.get().current;
  // …во время боя (await'ы) сработало фоновое обновление…
  await holder.refresh();
  // …и только теперь записывается урон.
  state.damage.me = (state.damage.me || 0) + 300;

  assert.equal(holder.get().current.damage.me, 300, 'урон должен быть виден в сохраняемом состоянии');
  assert.equal(holder.get().current.damage.other, 500, 'чужой урон тоже на месте');
  assert.equal(holder.get().current, state, 'ссылка на состояние не подменяется');
});

test('две одновременные атаки на одном инстансе складываются', async () => {
  const holder = createWorldBossRef({ refreshState: async () => day({ other: 100 }) });
  holder.set(day());

  const attack = async (name, dmg) => {
    const state = holder.get().current;
    await holder.refresh();          // фоновая синхронизация посреди боя
    await new Promise((r) => setTimeout(r, 1));
    state.damage[name] = (state.damage[name] || 0) + dmg;
  };
  await Promise.all([attack('p1', 11441), attack('p2', 12284)]);

  const d = holder.get().current.damage;
  assert.equal(d.p1, 11441);
  assert.equal(d.p2, 12284);
  assert.equal(d.other, 100);
});

test('троттлинг: чтений KV не больше одного за окно', async () => {
  let calls = 0;
  let clock = 1000;
  const holder = createWorldBossRef({
    refreshState: async () => { calls += 1; return day({ other: calls }); },
    throttleMs: 500,
    now: () => clock,
  });
  await holder.refresh();
  await holder.refresh();
  await holder.refresh();
  assert.equal(calls, 1, 'три запроса подряд — одно чтение');
  clock += 600;
  await holder.refresh();
  assert.equal(calls, 2, 'после окна читаем снова');
});

test('параллельные обновления не устраивают веер чтений KV', async () => {
  let calls = 0;
  const holder = createWorldBossRef({
    refreshState: async () => { calls += 1; await new Promise((r) => setTimeout(r, 5)); return day(); },
    throttleMs: 0,
  });
  await Promise.all([holder.refresh(), holder.refresh(), holder.refresh(), holder.refresh()]);
  assert.equal(calls, 1);
});

test('сбой чтения KV не роняет событие', async () => {
  const holder = createWorldBossRef({ refreshState: async () => { throw new Error('KV недоступен'); } });
  holder.set(day({ me: 42 }));
  const out = await holder.refresh();
  assert.equal(out.current.damage.me, 42, 'отвечаем по локальной копии');
});

test('ключи, исчезнувшие в свежей копии, не остаются в живой', async () => {
  const holder = createWorldBossRef({ refreshState: async () => ({ current: day().current, previous: null, championId: null }) });
  holder.set({ ...day(), championId: 'старый', mystery: 1 });
  await holder.refresh();
  assert.equal(holder.get().championId, null);
  assert.equal('mystery' in holder.get(), false);
});
