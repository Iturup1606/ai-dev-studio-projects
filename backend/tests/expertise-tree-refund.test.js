// Закрытие Древа мастерства: рубины возвращаются (2.0.21, решение владельца).
//
// Раздел убран из игры, но вложенные рубины игрок зарабатывал сам — в боях,
// заданиях и сундуках. Отнимать заработанное за наше решение закрыть механику
// нечестно, поэтому при первом входе рубины возвращаются на счёт. Ресурсы замка
// (золото, дерево, камень, железо) из другой ветки прокачки не возвращаются —
// так решил владелец.
//
// Обнуление талантов заодно снимает их боевые бонусы: формулы читают
// user.expertise и на нулях ничего не добавляют.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const at = require('../account-talents');

const withTalents = (level) => {
  const user = { id: 'u1', bloodRubies: 0, expertise: {} };
  for (const id of at.TALENT_IDS) user.expertise[id] = level;
  return user;
};

describe('возврат за закрытое Древо мастерства', () => {
  it('рубины возвращаются по фактически уплаченной цене уровней', () => {
    // Точную формулу цены тест намеренно НЕ дублирует: она живёт в модуле и
    // менялась вместе с балансом беты, а копия в тесте разошлась бы с ней молча.
    // Проверяем свойства возврата, которые обязаны выполняться при любой цене.
    const three = withTalents(3);
    const refunded = at.refundExpertiseTree(three);
    assert.equal(three.bloodRubies, refunded, 'возвращённое обязано лечь на счёт');
    assert.ok(refunded >= at.TALENT_IDS.length * at.talentUpgradeCost(0),
      'возврат меньше цены первых уровней — часть вложений потерялась');

    // Кто вложил больше — получает больше.
    const five = withTalents(5);
    assert.ok(at.refundExpertiseTree(five) > refunded);
  });

  it('таланты обнуляются — их бонусы больше не действуют', () => {
    const user = withTalents(5);
    at.refundExpertiseTree(user);
    assert.ok(Object.values(user.expertise).every((v) => v === 0), 'уровень таланта остался — бонус продолжит работать');
  });

  it('повторный вход не возвращает рубины второй раз', () => {
    // Миграция выполняется при КАЖДОЙ загрузке профиля: без отметки игрок
    // печатал бы рубины простым обновлением страницы.
    const user = withTalents(4);
    const first = at.refundExpertiseTree(user);
    const before = user.bloodRubies;
    const second = at.refundExpertiseTree(user);
    assert.ok(first > 0);
    assert.equal(second, 0);
    assert.equal(user.bloodRubies, before);
  });

  it('игрок без вложений ничего не получает, но помечается', () => {
    const user = { id: 'u2', bloodRubies: 7, expertise: {} };
    assert.equal(at.refundExpertiseTree(user), 0);
    assert.equal(user.bloodRubies, 7, 'чужие рубины трогать нельзя');
    assert.ok(user.expertiseRefundedAt, 'без отметки профиль пересчитывался бы вечно');
  });

  it('профиль без поля талантов не роняет миграцию', () => {
    const user = { id: 'u3', bloodRubies: 3 };
    assert.doesNotThrow(() => at.refundExpertiseTree(user));
    assert.equal(user.bloodRubies, 3);
  });
});
