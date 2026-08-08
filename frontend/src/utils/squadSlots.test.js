// Отряд как три слота (1.9.88, две жалобы владельца).
//
// «Снял героя — место свободно, ничего не двигается» и «снимаешь героев, а они
// автоматом возвращаются до обновы». Оба бага жили здесь: строй схлопывался к
// началу, а пустой отряд клиент считал отсутствием данных и восстанавливал.
import { describe, it, expect } from 'vitest';
import { padSlots, slotsToTeam, serverSquadSlots, sameSlots } from './squadSlots';

const user = (over = {}) => ({
  heroes: [{ uid: 'a' }, { uid: 'b' }, { uid: 'c' }, { uid: 'd' }],
  ...over,
});

describe('форма отряда', () => {
  it('всегда три слота', () => {
    expect(padSlots(['a'])).toEqual(['a', null, null]);
    expect(padSlots([])).toEqual([null, null, null]);
    expect(padSlots(null)).toEqual([null, null, null]);
    expect(padSlots(['a', 'b', 'c', 'd'])).toEqual(['a', 'b', 'c']);
  });

  it('в бой уходит состав без дырок', () => {
    expect(slotsToTeam([null, 'b', null])).toEqual(['b']);
  });
});

describe('строй приходит с сервера', () => {
  it('позиции сохраняются, а не сдвигаются к началу', () => {
    const slots = serverSquadSlots(user({ activeSquad: [null, 'b', 'c'] }));
    expect(slots).toEqual([null, 'b', 'c']);
  });

  it('пустой отряд — это ВЫБОР игрока, а не «нет данных»', () => {
    // Ровно тот баг: снятые герои возвращались сами до перезагрузки.
    const slots = serverSquadSlots(user({ activeSquad: [null, null, null], battleTeam: [] }));
    expect(slots).toEqual([null, null, null]);
  });

  it('чужие и удалённые герои вычищаются, но слот не съезжает', () => {
    const slots = serverSquadSlots(user({ activeSquad: ['zzz', 'b', 'c'] }));
    expect(slots).toEqual([null, 'b', 'c']);
  });

  it('старый профиль без слотов читается из боевого состава', () => {
    const slots = serverSquadSlots(user({ battleTeam: ['a', 'b'] }));
    expect(slots).toEqual(['a', 'b', null]);
  });

  it('профиля без отряда вообще — не трогаем локальный', () => {
    expect(serverSquadSlots(user())).toBeNull();
    expect(serverSquadSlots(null)).toBeNull();
  });
});

describe('сравнение строя', () => {
  it('перестановка внутри отряда — это ИЗМЕНЕНИЕ', () => {
    // Иначе синхронизация проспала бы смену строя: состав тот же, смысл другой.
    expect(sameSlots(['a', 'b', null], ['b', 'a', null])).toBe(false);
  });

  it('одинаковые слоты совпадают независимо от формы входа', () => {
    expect(sameSlots(['a'], ['a', null, null])).toBe(true);
  });
});
