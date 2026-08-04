// Магазин обязан показывать, ЧТО даёт элитный пропуск (1.9.57).
//
// Жалоба владельца: «проверь в магазине показывает ли при нажатии на этот
// пропуск информацию». Не показывал: по нажатию была одна строка «премиум +
// elite награды», без единой цифры — вчерашние плюшки (восстановление боёв,
// 15 боёв арены, вторая попытка на этап карты) игрок нигде не видел и покупал
// вслепую.
//
// Числа отдаёт сервер (/api/game-config → elitePassPerks), клиент их только
// подставляет в текст. Этот тест держит именно связку: значения в выдаче обязаны
// совпадать с боевыми константами, иначе описание в магазине снова начнёт врать.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ELITE_REGEN_MULT, ELITE_PVP_MAX, pvpEnergy } = require('../battle-energy');
const { MAP_ATTEMPTS_DEFAULT, MAP_ATTEMPTS_ELITE } = require('../battle-context');

const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

/** Тот же расчёт, что отдаёт роут: держим его в одном месте с боевыми константами. */
function perks() {
  return {
    regenFasterPct: Math.round((1 - ELITE_REGEN_MULT) * 100),
    pvpBattlesPerDay: ELITE_PVP_MAX,
    pvpBattlesBase: pvpEnergy.max,
    mapAttempts: MAP_ATTEMPTS_ELITE,
    mapAttemptsBase: MAP_ATTEMPTS_DEFAULT,
  };
}

describe('элитный пропуск: магазин показывает, что именно покупают', () => {
  it('сервер отдаёт плюшки в общем конфиге', () => {
    assert.ok(
      SERVER_SRC.includes('function publicElitePassPerks()'),
      'плюшки обязан считать сервер — копия чисел в клиенте начнёт врать после правки баланса',
    );
    assert.ok(
      SERVER_SRC.includes('elitePassPerks: publicElitePassPerks()'),
      '/api/game-config должен отдавать elitePassPerks',
    );
  });

  it('версия конфига поднята — иначе клиенты не увидят новое поле', () => {
    // /api/game-config отвечает notModified, когда версия у клиента совпала.
    // Добавить поле и оставить старую версию — значит не доставить его никому.
    assert.ok(
      !SERVER_SRC.includes("const GAME_CONFIG_VERSION = 'cfg-v3';"),
      'поле добавлено, а версия осталась прежней — старые клиенты получат notModified',
    );
  });

  it('числа совпадают с теми, по которым реально работает пропуск', () => {
    const p = perks();
    assert.equal(p.regenFasterPct, 50, 'восстановление боёв — на 50% быстрее');
    assert.equal(p.pvpBattlesPerDay, 15);
    assert.equal(p.pvpBattlesBase, 10, 'обычному игроку — прежние 10');
    assert.equal(p.mapAttempts, 2);
    assert.equal(p.mapAttemptsBase, 1);
  });

  it('в описании нет ни одной цифры-заглушки — все подставляются', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', 'frontend', 'src', 'utils', 'shopRewardText.js'), 'utf8',
    );
    for (const key of ['elitePerkRegen', 'elitePerkPvp', 'elitePerkMap']) {
      assert.ok(src.includes(`${key}:`), `нет строки ${key}`);
    }
    // Строки обязаны быть с подстановками, а не с вписанными числами.
    const ru = src.slice(src.indexOf("elitePerkRegen: 'Бои"), src.indexOf("elitePerkRegen: 'Бои") + 400);
    assert.ok(/\{pct\}/.test(ru) && /\{n\}/.test(ru) && /\{base\}/.test(ru),
      'числа должны подставляться с сервера, а не быть вписаны в текст');
    assert.ok(!/50%|15 |вместо 10/.test(ru.replace(/\{[a-z]+\}/g, '')),
      'в тексте не должно быть вписанных значений — они придут с сервера');
  });
});
