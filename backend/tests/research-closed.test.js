// Институт закрыт до доработки (1.9.71, решение владельца: «убери всё, что там
// есть, и напиши скоро»).
//
// Закрывать раздел только на экране мало: старый клиент и прямой запрос будут
// списывать ресурсы в раздел, которого для игрока нет. Здесь проверяется, что
// закрыт именно ВХОД, а не всё подряд: уже начатое исследование доводится и
// забирается, изученное продолжает работать.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');

function routeBody(route) {
  const start = src.indexOf(`app.post('${route}'`);
  assert.ok(start >= 0, `${route} не найден`);
  const rest = src.slice(start);
  const next = rest.slice(1).search(/app\.(post|get)\('/);
  return next > 0 ? rest.slice(0, next + 1) : rest;
}

describe('институт закрыт', () => {
  it('флаг закрытия объявлен', () => {
    assert.match(src, /const RESEARCH_CLOSED = true;/);
  });

  it('старт исследования отвечает отказом с понятным кодом', () => {
    const body = routeBody('/api/research/upgrade');
    assert.ok(body.includes('RESEARCH_CLOSED'), 'роут должен проверять флаг');
    assert.ok(body.includes('status: 410'), 'отказ отдаётся как 410 Gone');
    // Отказ обязан стоять ДО списания, иначе ресурсы уйдут в закрытый раздел.
    assert.ok(
      body.indexOf('RESEARCH_CLOSED') < body.indexOf('ac.chargeResources'),
      'проверка должна стоять раньше списания ресурсов',
    );
  });

  it('получение начатого исследования НЕ закрыто', () => {
    const body = routeBody('/api/research/claim');
    assert.ok(!body.includes('RESEARCH_CLOSED'), 'начатое до закрытия нужно дать забрать');
  });

  it('список отдаёт признак закрытия — клиент любой версии поймёт причину', () => {
    assert.match(src, /closed: RESEARCH_CLOSED/);
  });
});
