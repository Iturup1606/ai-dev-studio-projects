// Отряд на шахте — причина видна ДО нажатия «Атаковать» (1.9.43).
//
// Жалоба игрока: «при нажатии на атаковать всплывает надпись, не могу
// атаковать». Правило серверное и намеренное — отряд, отправленный добывать
// ресурсы, в бой не идёт. Но экран арены об этом молчал: писал «Отряд готов к
// бою», кнопка была активной, и отказ прилетал только ПОСЛЕ нажатия.
// territorySquads сервер шлёт давно — занятость была известна заранее.
import { describe, it, expect } from 'vitest';
import { squadMiningReason, pvpFightDisabledReason } from './DisabledCtaHint';

const t = (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key);

describe('подсказка про отряд на шахте', () => {
  it('молчит, когда боевой отряд свободен', () => {
    expect(squadMiningReason({ territorySquads: {}, t })).toBe(null);
    // На шахте второй отряд — боевому (индекс 0) это не мешает.
    expect(squadMiningReason({ territorySquads: { 1: 'gold' }, t })).toBe(null);
  });

  it('срабатывает, когда на шахте именно боевой отряд', () => {
    expect(squadMiningReason({ territorySquads: { 0: 'gold' }, t })).toBe('cta.squadMining');
  });

  it('ключи приходят строками (JSON) — это тоже должно ловиться', () => {
    expect(squadMiningReason({ territorySquads: { '0': 'iron' }, t })).toBe('cta.squadMining');
  });

  it('называет номер свободного отряда, если он собран', () => {
    // Совет «собери другой отряд» бесполезен тому, у кого он уже собран.
    const r = squadMiningReason({ territorySquads: { 0: 'gold' }, freeSquads: [1, 2], t });
    expect(r).toBe('cta.squadMiningSwitch:{"n":"2, 3"}');
  });

  it('сам боевой отряд не предлагается как замена самому себе', () => {
    const r = squadMiningReason({ territorySquads: { 0: 'gold' }, freeSquads: [0], t });
    expect(r).toBe('cta.squadMining');
  });

  it('шахта важнее прочих причин — иначе игрок чинит не то', () => {
    // Без отряда И на шахте: сначала сообщаем про шахту, потому что именно она
    // вызывает отказ сервера.
    const r = pvpFightDisabledReason({
      selectedCount: 3, arenaEnergy: 10, pvpSessionId: 'x',
      territorySquads: { 0: 'gold' }, t,
    });
    expect(r).toBe('cta.squadMining');
  });

  it('когда отряд не на шахте, прежние причины работают как раньше', () => {
    expect(pvpFightDisabledReason({ selectedCount: 0, arenaEnergy: 10, territorySquads: {}, t }))
      .toBe('cta.pvpPickSquad');
    expect(pvpFightDisabledReason({ selectedCount: 3, arenaEnergy: 0, territorySquads: {}, t }))
      .toBe('cta.pvpNoEnergy');
  });
});
