// Обменник ресурсов и карты призыва (1.9.89, постановка владельца).
//
// Тесты стерегут ЭКОНОМИКУ: курс, дневные лимиты и то, что обменник не
// становится дешевле алтаря. Ошибка здесь печатает ценность из воздуха —
// это не косметика.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const ex = require('../exchange');
const { GOLD_SUMMON_COST } = require('../gold-altar');
const { BLOOD_RUBY_DAILY_CAP } = require('../account-talents');

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 7, 9, 12, 0, 0);

const player = (over = {}) => ({
  id: 'u1',
  buildings: {
    gold_mine: { level: 5 }, sawmill: { level: 5 }, quarry: { level: 5 }, iron_mine: { level: 5 },
  },
  resources: {
    gold: 9_000_000, wood: 1_000_000, stone: 1_000_000, iron: 1_000_000, summonCards: 0,
  },
  ...over,
});

describe('курс обмена', () => {
  it('две единицы за одну — в любую сторону', () => {
    // Ровный курс обнулил бы выбор, какую шахту качать: любой излишек стал бы
    // дефицитным золотом. Половина — цена за то, что копил не то.
    assert.equal(ex.EXCHANGE_RATE, 2);
    assert.equal(ex.receiveFor(1000), 500);
    const r = ex.planResourceSwap(player(), { from: 'wood', to: 'gold', amount: 1000, now: T0 });
    assert.equal(r.ok, true);
    assert.equal(r.get, 500);
  });

  it('курс одинаковый для всех пар', () => {
    // Отдельная «цена золота» была бы второй таблицей ценностей рядом с
    // добычей — они разъедутся при первой правке баланса.
    for (const from of ex.EXCHANGEABLE) {
      for (const to of ex.EXCHANGEABLE) {
        if (from === to) continue;
        const r = ex.planResourceSwap(player(), { from, to, amount: 2000, now: T0 });
        assert.equal(r.get, 1000, `${from}→${to}`);
      }
    }
  });

  it('нечётное количество не проходит — округление не в пользу игрока', () => {
    const r = ex.planResourceSwap(player(), { from: 'wood', to: 'gold', amount: 999, now: T0 });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'EXCHANGE_ODD_AMOUNT');
  });

  it('сам в себя не меняется', () => {
    assert.equal(
      ex.planResourceSwap(player(), { from: 'gold', to: 'gold', amount: 100, now: T0 }).code,
      'EXCHANGE_SAME_RESOURCE',
    );
  });

  it('алмазы и карты не обмениваются — премиум-валюту не печатаем', () => {
    for (const bad of ['crystals', 'summonCards', 'heroDust']) {
      assert.equal(
        ex.planResourceSwap(player(), { from: bad, to: 'gold', amount: 100, now: T0 }).code,
        'EXCHANGE_BAD_RESOURCE',
        bad,
      );
      assert.equal(
        ex.planResourceSwap(player(), { from: 'gold', to: bad, amount: 100, now: T0 }).code,
        'EXCHANGE_BAD_RESOURCE',
        bad,
      );
    }
  });

  it('нет ресурса — нет обмена', () => {
    const poor = player({ resources: { wood: 10 } });
    assert.equal(
      ex.planResourceSwap(poor, { from: 'wood', to: 'gold', amount: 1000, now: T0 }).code,
      'EXCHANGE_NOT_ENOUGH',
    );
  });
});

describe('дневной лимит', () => {
  it('1 500 000 отданных единиц в сутки — решение владельца', () => {
    assert.equal(ex.DAILY_CAP, 1_500_000);
    assert.equal(ex.dailyExchangeCap(), 1_500_000);
  });

  it('лимит одинаковый для всех — и новичку, и ветерану', () => {
    // Привязка к добыче делала бы обменник для новичка бесполезным, а разбор
    // «почему у соседа больше» — вечным вопросом в чате.
    assert.equal(ex.dailyExchangeCap(player({ buildings: {} })), 1_500_000);
    assert.equal(ex.dailyExchangeCap(player({
      buildings: { gold_mine: { level: 15 }, sawmill: { level: 15 } },
    })), 1_500_000);
  });

  it('исчерпанный лимит закрывает обмен, а не режет его молча', () => {
    const u = player();
    ex.commitResourceSwap(u, ex.DAILY_CAP, T0);
    const r = ex.planResourceSwap(u, { from: 'wood', to: 'gold', amount: 1000, now: T0 });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'EXCHANGE_DAILY_LIMIT');
  });

  it('лимит обнуляется в новых сутках', () => {
    const u = player();
    ex.commitResourceSwap(u, ex.DAILY_CAP, T0);
    assert.equal(ex.remainingToday(u, T0), 0);
    assert.equal(ex.remainingToday(u, T0 + DAY), ex.DAILY_CAP);
  });

  it('лимит считает ОТДАННОЕ, а не полученное', () => {
    // Иначе обменять можно было бы вдвое больше заявленного.
    const u = player();
    ex.commitResourceSwap(u, 1000, T0);
    assert.equal(ex.remainingToday(u, T0), ex.DAILY_CAP - 1000);
  });
});

describe('лавка: карты, алмазы и рубины', () => {
  it('золотой рецепт стоит 1M золота (решение владельца)', () => {
    // Дешевле алтаря быть нельзя — иначе алтарь можно закрывать.
    assert.equal(ex.cardRecipe('gold').cost.gold, 1_000_000);
  });

  it('сборный рецепт берёт то, что иначе лежит мёртвым грузом', () => {
    const surplus = ex.cardRecipe('surplus');
    assert.deepEqual(Object.keys(surplus.cost).sort(), ['iron', 'stone', 'wood']);
    assert.equal(surplus.cost.gold, undefined, 'золото в сборном рецепте не участвует');
  });

  it('алмазы: миллион золота за ровно один алмазный призыв, раз в сутки', () => {
    const r = ex.cardRecipe('crystals');
    assert.equal(r.cost.gold, 1_000_000);
    assert.equal(r.gain.crystals, ex.SUMMON_CRYSTALS_SINGLE);
    assert.equal(r.limit, 1);
  });

  it('алмазы дороже золотого призыва — алтарь остаётся выгоднее', () => {
    // 500К за призыв алмазами против 200К за золотой. Иначе алтарь обесценится.
    assert.ok(ex.cardRecipe('crystals').cost.gold > GOLD_SUMMON_COST.single);
  });

  it('кровавые рубины: миллион золота за сотню, дважды в сутки', () => {
    const r = ex.cardRecipe('bloodRubies');
    assert.equal(r.cost.gold, 1_000_000);
    assert.equal(r.gain.bloodRubies, 100);
    assert.equal(r.limit, 2);
  });

  it('у премиум-лотов потолки УЖЕ, чем у карт', () => {
    // Золото фармится; широкий путь к алмазам и рубинам обесценил бы их.
    assert.ok(ex.cardRecipe('crystals').limit < ex.cardRecipe('gold').limit);
    assert.ok(ex.cardRecipe('bloodRubies').limit < ex.cardRecipe('gold').limit);
  });

  it('дневной потолок рубинов вмещает оба захода', () => {
    // 2 × 100 = 200 при потолке начисления 300 — покупка не срежется молча.
    const { BLOOD_RUBY_DAILY_CAP } = require('../account-talents');
    const r = ex.cardRecipe('bloodRubies');
    assert.ok(r.gain.bloodRubies * r.limit <= BLOOD_RUBY_DAILY_CAP);
  });

  it('рубины проверяются по СВОЕМУ балансу, а не в resources', () => {
    // user.bloodRubies — отдельное поле профиля (account-talents).
    assert.equal(ex.balanceOf({ bloodRubies: 42, resources: {} }, 'bloodRubies'), 42);
    assert.equal(ex.balanceOf({ resources: { gold: 7 } }, 'gold'), 7);
  });

  it('обмен на рубины доступен даже при выбранном дневном потолке начисления', () => {
    // Решение владельца: «обмен всегда доступен». Источник 'exchange' объявлен
    // безлимитным (RUBY_UNCAPPED_SOURCES) — общий потолок 300, выбранный в боях,
    // рубиновый ЛОТ больше не отбивает. Ограничивает лот только свой лимит 2/день.
    const today = new Date(T0).toISOString().slice(0, 10);
    const capped = player({ rubyEarnDay: today, rubyEarnToday: 300 });
    const r = ex.planCardCraft(capped, { recipeId: 'bloodRubies', now: T0 });
    assert.equal(r.ok, true);
  });

  it('у каждого лота СВОЙ дневной счётчик', () => {
    // Общий счётчик означал бы, что покупка алмазов съедает дневные призывы.
    const u = player();
    for (let i = 0; i < ex.DAILY_CARD_LIMIT; i += 1) {
      assert.equal(ex.planCardCraft(u, { recipeId: 'surplus', now: T0 }).ok, true);
      ex.commitCardCraft(u, 'surplus', T0);
    }
    assert.equal(ex.planCardCraft(u, { recipeId: 'surplus', now: T0 }).code, 'EXCHANGE_CARD_LIMIT');
    assert.equal(ex.planCardCraft(u, { recipeId: 'gold', now: T0 }).ok, true, 'другой лот не задет');
    assert.equal(ex.planCardCraft(u, { recipeId: 'crystals', now: T0 }).ok, true);

    // Алмазы — ровно один заход в сутки.
    ex.commitCardCraft(u, 'crystals', T0);
    assert.equal(ex.planCardCraft(u, { recipeId: 'crystals', now: T0 }).code, 'EXCHANGE_CARD_LIMIT');

    // Рубины — два.
    ex.commitCardCraft(u, 'bloodRubies', T0);
    assert.equal(ex.planCardCraft(u, { recipeId: 'bloodRubies', now: T0 }).ok, true);
    ex.commitCardCraft(u, 'bloodRubies', T0);
    assert.equal(ex.planCardCraft(u, { recipeId: 'bloodRubies', now: T0 }).code, 'EXCHANGE_CARD_LIMIT');
  });

  it('лоты и обмен ресурсов считаются РАЗДЕЛЬНО', () => {
    const u = player();
    ex.commitResourceSwap(u, ex.DAILY_CAP, T0);
    assert.equal(ex.planCardCraft(u, { recipeId: 'surplus', now: T0 }).ok, true);
  });

  it('новые сутки возвращают лоты', () => {
    const u = player();
    for (let i = 0; i < ex.DAILY_CARD_LIMIT; i += 1) ex.commitCardCraft(u, 'gold', T0);
    assert.equal(ex.lotRemainingToday(u, 'gold', T0), 0);
    assert.equal(ex.lotRemainingToday(u, 'gold', T0 + DAY), ex.DAILY_CARD_LIMIT);
  });

  it('не хватает ресурсов — отказ до списания', () => {
    const poor = player({ resources: { wood: 300_000, stone: 300_000, iron: 10 } });
    assert.equal(ex.planCardCraft(poor, { recipeId: 'surplus', now: T0 }).code, 'EXCHANGE_NOT_ENOUGH');
  });

  it('неизвестный рецепт отклоняется', () => {
    assert.equal(ex.planCardCraft(player(), { recipeId: 'free', now: T0 }).code, 'EXCHANGE_BAD_RECIPE');
  });
});

describe('конфиг для экрана', () => {
  it('несёт курс, лимиты и рецепты — экран ничего не считает сам', () => {
    const c = ex.publicExchangeConfig(player(), T0);
    assert.equal(c.rate, ex.EXCHANGE_RATE);
    assert.deepEqual(c.resources, ['gold', 'wood', 'stone', 'iron']);
    assert.equal(c.daily.cap, ex.DAILY_CAP);
    assert.equal(c.recipes.length, ex.CARD_RECIPES.length);
    assert.ok(c.recipes.every((r) => r.id && r.cost && r.gain && r.limit));
  });

  /**
   * Жалоба игрока (2.0.8) была про общий потолок 300, который отбивал рубиновый
   * лот, хотя сам лот показывал «2 из 2». Владелец решил радикально: обмен на
   * рубины БЕЗЛИМИТНЫЙ (RUBY_UNCAPPED_SOURCES). Значит лот не несёт потолка
   * вовсе — ни total, ни left, — и экран не рисует ложную преграду.
   */
  it('рубиновый лот не несёт дневного потолка — обмен всегда доступен', () => {
    const u = player();
    const c = ex.publicExchangeConfig(u, T0);
    const ruby = c.recipes.find((r) => r.id === 'bloodRubies');
    assert.equal(ruby.gainCapTotal, null);
    assert.equal(ruby.gainCapLeft, null);
    assert.equal(ruby.gainCapBlocked, false);
  });

  it('выбранный общий потолок 300 больше НЕ помечает и не блокирует рубиновый лот', () => {
    const u = player();
    u.rubyEarnDay = new Date(T0).toISOString().slice(0, 10);
    u.rubyEarnToday = BLOOD_RUBY_DAILY_CAP;
    const ruby = ex.publicExchangeConfig(u, T0).recipes.find((r) => r.id === 'bloodRubies');

    assert.equal(ruby.left, 2, 'сам лот ещё не тронут');
    assert.equal(ruby.gainCapLeft, null);
    assert.equal(ruby.gainCapBlocked, false);
    // И сервер пропускает крафт: безлимитный источник потолком не отбивается.
    assert.equal(ex.planCardCraft(u, { recipeId: 'bloodRubies', now: T0 }).ok, true);
  });

  it('лоты без рубинов потолком не помечаются', () => {
    const c = ex.publicExchangeConfig(player(), T0);
    for (const id of ['gold', 'surplus', 'crystals']) {
      const r = c.recipes.find((x) => x.id === id);
      assert.equal(r.gainCapTotal, null, id);
      assert.equal(r.gainCapLeft, null, id);
      assert.equal(r.gainCapBlocked, false, id);
    }
  });

  it('остатки уменьшаются после сделок', () => {
    const u = player();
    ex.commitResourceSwap(u, 1000, T0);
    ex.commitCardCraft(u, 'gold', T0);
    const c = ex.publicExchangeConfig(u, T0);
    assert.equal(c.daily.left, ex.DAILY_CAP - 1000);
    assert.equal(c.recipes.find((r) => r.id === 'gold').left, ex.DAILY_CARD_LIMIT - 1);
    assert.equal(c.recipes.find((r) => r.id === 'surplus').left, ex.DAILY_CARD_LIMIT);
  });

  it('рецепты отдаются копией — экран не может испортить таблицу', () => {
    const c = ex.publicExchangeConfig(player(), T0);
    c.recipes[0].cost.gold = 1;
    assert.equal(ex.cardRecipe('gold').cost.gold, 1_000_000);
  });
});
