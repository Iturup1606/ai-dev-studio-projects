// Контракт персистентности мутирующих роутов (chore/route-persist-contract-test).
//
// Прод-баг 07.08: op обменника осколков мутировал профиль, но не вызывал
// saveDataToDisk — обмен жил в памяти инстанса и откатывался на холодном
// инстансе. Контракт «каждая мутация сохраняется до ответа» держался на
// дисциплине. Этот тест превращает его в проверяемое правило:
//
//   КАЖДЫЙ мутирующий роут (POST/PUT/DELETE/PATCH) обязан либо содержать
//   вызов сохранения из основного семейства (SAVE_RE) — в теле обработчика
//   или в делегированном op'е того же файла, — либо стоять в WHITELIST с
//   маркером альтернативной персистентности/причины.
//
// Новый роут без сохранения УПАДЁТ здесь — добавь сейв или осознанный
// whitelist с комментарием. Статический уровень: тест не доказывает, что
// сохраняется именно нужная мутация; структурный ответ (автосейв обёртки) —
// docs/ROUTE-PERSIST-AUTOSAVE-DESIGN.md.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const BACKEND = path.join(__dirname, '..');

// Файл регистрирует роут(ы), если в нём есть хотя бы одна строка вида
// app.post/put/delete/patch(...) — та же форма, что ROUTE_START ниже.
const HAS_ROUTE_RE = /^\s*app\.(post|put|delete|patch)\(/m;

// Раньше здесь был ручной список ('server.js', 'shop-routes.js') — телеграм-
// вебхук и admin-shop-refund.js завели свои роуты прямо в backend/ и остались
// невидимы сканеру. Теперь backend/*.js (без рекурсии — как и раньше,
// подпапки кроме routes/ не сканируются) проверяется на наличие регистраций
// автоматически, новый файл с роутом в корне подхватится сам.
//
// solana-loader.js — единственное осознанное исключение из автоскана: это не
// роуты, а лениво грузящийся рантайм-обвес (см. его шапку). Когда Solana SDK
// не поднялся (ESM-only зависимость / битый env на деплое), он регистрирует
// 6 заглушек-503 с ТЕМИ ЖЕ путями, что и настоящие роуты в solana-routes.js
// (которые сканер видит и проверяет отдельно) — просто res.status(503), без
// чтения req.body и без мутации, whitelist им не нужен по сути. Но раз
// Express не поднимает оба набора одновременно, а сканер статический и не
// знает про рантайм-ветвление, эти заглушки текстово всплывают как
// самостоятельные (мнимые) офендеры с тем же method+path — что маскирует
// реальный контракт настоящих роутов под тем же именем. Поэтому файл целиком
// исключён здесь, а не заведён под whitelist по каждому из 6 путей.
const EXCLUDED_FILES = new Set(['solana-loader.js']);
const FILES = [
  ...fs.readdirSync(BACKEND)
    .filter((f) => f.endsWith('.js'))
    .filter((f) => !EXCLUDED_FILES.has(f))
    .filter((f) => HAS_ROUTE_RE.test(fs.readFileSync(path.join(BACKEND, f), 'utf8')))
    .sort(),
  ...fs.readdirSync(path.join(BACKEND, 'routes'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join('routes', f)),
];

// Основное семейство сохранений: сейв профиля(ей) игрока до ответа.
// persistWorld — сохранение СОСТОЯНИЯ МИРА (не профиля): им пользуется
// админский возврат урона по мировому боссу, где мутируется world, а не user.
const SAVE_RE = /saveDataToDisk|saveRequestUserWithRetry|saveSecondaryUser|storage\.saveUser|saveUsersDirect|enqueueSave|applyAttack\(|persistWorld\(/;

/**
 * Осознанные исключения. marker — регексп, который ОБЯЗАН найтись в теле
 * роута: так whitelist не протухает (убрали альтернативную персистентность —
 * тест упадёт) и документирует, ЧТЕМ роут сохраняется вместо основного пути.
 */
const WHITELIST = [
  { route: "POST /api/admin/season/previous/freeze", marker: /saveSeasonBoardsBlob/,
    why: 'снимок таблиц закрытия сезона живёт своим KV-ключом (season-boards), профили не мутируются' },
  { route: "POST /api/admin/season/previous/pin", marker: /saveSeasonPinsBlob/,
    why: 'ручные места в таблице закрытия сезона живут своим KV-ключом (season-pins), профили игроков не трогаются — рейтинг в них остаётся историческим' },
  { route: "POST /api/admin/contest/redistribute", marker: /saveMaintenanceBlob/,
    why: 'снимает отметку раздачи конкурса в maintenance-blob, профили игроков не трогает — свой персист' },
  { route: "POST /api/expertise/upgrade", marker: /EXPERTISE_TREE_CLOSED/,
    why: 'Древо мастерства закрыто (2.0.21): роут только отвечает 410, ничего не меняет и не выдаёт — сохранять нечего' },
  { route: "POST /api/market/listing/buy", marker: /MARKET_SETTLEMENT_NOT_WIRED/,
    why: 'заглушка 501: расчёты покупателя с продавцом ведёт линия shop-*, до неё лот закрывать нельзя — иначе товар уйдёт бесплатно' },
  { route: "POST /api/admin/config", marker: /remoteConfig\.writeAll/,
    why: 'remote-config пишется своим ключом KV (writeAll), профиль игрока не мутируется' },
  { route: "POST /api/client-error", marker: /clientErrorLog\.push/,
    why: 'телеметрия клиентских ошибок — свой KV-лист, игрового состояния нет' },
  { route: "POST /api/craft/create", marker: /RECIPES_REMOVED/,
    why: 'заглушка 410: крафт по рецептам убран (решение владельца), мутации нет — уже скрафченное лежит в рюкзаке' },
  { route: "POST /api/lord/add-xp", marker: /LORD_XP_SERVER_ONLY/,
    why: 'заглушка 403: опыт лорда начисляется боями, мутации нет' },
  { route: "POST /api/equipment/equip", marker: /LORD_GEAR_REMOVED/,
    why: 'депрекейт-шим: только normalizeEquipment (идемпотентная форма), ценной мутации нет' },
  { route: "POST /api/equipment/unequip", marker: /LORD_GEAR_REMOVED/,
    why: 'депрекейт-шим: то же, что equip' },
  { route: "POST /api/debug/give-resources", marker: /IS_DEV_SERVER/,
    why: 'debug-роут под IS_DEV_SERVER: на проде 404, мутация без сейва возможна только локально' },
  { route: "POST /api/shop/buy-crystals", marker: /CRYSTALS_GOLD_DISABLED/,
    why: 'заглушка 403: покупка за золото отключена, мутации нет' },
  { route: "POST /api/season-pass/buy", marker: /SEASON_PASS_USE_SHOP/,
    why: 'покупка за алмазы отключена (отправляет в Real Shop); живая ветка сохраняет' },
  { route: "POST /api/craft/convert-resource", marker: /RESOURCE_CONVERT_DISABLED/,
    why: 'заглушка 410: обмен ресурсов на материалы отключён, мутации нет' },
  { route: "POST /api/world-chat/send", marker: /pushWorldChatMessage/,
    why: 'сообщение персистится в ленту чата (свой Redis-лист), профиль не мутируется' },
  { route: "POST /api/real-shop/rpc", marker: /createRpcProxyHandler/,
    why: 'RPC-прокси к Solana, игрового состояния нет' },
  { route: "POST /api/real-shop/simulate", marker: /simulate/,
    why: 'симуляция заказа без выдачи и без мутации состояния' },
  { route: "POST /api/real-shop/orders", marker: /createOrder\(/,
    why: 'заказ персистится в aob:shop:order:* внутри createOrder; профиль не мутируется' },
  { route: "POST /api/real-shop/orders/stars", marker: /createStarsOrder\(/,
    why: 'заказ персистится в aob:shop:order:* внутри createStarsOrder; профиль не мутируется' },
  { route: "POST /api/telegram/webhook", marker: /handleSuccessfulPayment\(/,
    why: 'персист через grantPersistVerify → await saveDataToDisk внутри handleSuccessfulPayment (telegram-webhook.js:101)' },
  { route: "POST /api/real-shop/orders/:orderId/confirm", marker: /grantPersistVerify/,
    why: 'выдача идёт grantPersistVerify: grant → await сохранения → read-back доказательство' },
  { route: "POST /api/admin/real-shop/test-grant", marker: /grantPersistVerify/,
    why: 'админ-выдача через grantPersistVerify (save + read-back)' },
  { route: "POST /api/admin/real-shop/force-grant", marker: /grantPersistVerify/,
    why: 'админ-выдача через grantPersistVerify (save + read-back)' },
  { route: "POST /api/admin/real-shop/reconcile-order", marker: /grantPersistVerify/,
    why: 'доздача заказа через grantPersistVerify (save + read-back)' },
  { route: "POST /api/battle/combat-report/simulate", marker: /Манекен/,
    why: 'симуляция боя на манекенах, состояние не мутируется' },
  { route: "POST /api/battle/pve-preview", marker: /createPveBattleSession/,
    why: 'превью пишет короткоживущую боевую сессию в KV через createPveBattleSession' },
  { route: "POST /api/preregister", marker: /processPreregister/,
    why: 'заявки лендинга пишет модуль preregister (своё хранилище), игроков нет' },
  { route: "POST /api/admin/economy/season-drill", marker: /runSeasonResetDrill\(/,
    why: "работает на клоне (mode 'copy-only', liveDataMutated false), живые данные не мутируются" },
  { route: "POST /api/admin/mail/preview", marker: /buildMailPreview\(/,
    why: 'чистая функция, только резолв получателей и подпись превью-токена, мутаций нет' },
  { route: "POST /api/admin/mail/send", marker: /saveRecipients\(/,
    why: 'письма кладутся в user.mailbox, персист через saveRecipients → await saveUsers/storage.saveUser с CAS-ретраями' },
  { route: "POST /api/admin/maintenance", marker: /setMaintenance\(/,
    why: 'глобальный флаг в свой KV-ключ через await storage.saveMaintenanceBlob, профили не трогает' },
  { route: "POST /api/analytics/event", marker: /recordGameEvent\(/,
    why: 'эфемерная телеметрия в in-memory буфер на 5000 записей, никуда не персистится по дизайну' },
];

const ROUTE_START = /^\s*app\.(post|put|delete|patch)\(\s*'([^']+)'/;

/** Тело регистрации роута: до строки «});» на ТОМ же отступе, что и начало.
 *  Вложенные блоки закрываются глубже, литералы — «};» без скобки, поэтому
 *  первая такая строка и есть конец обработчика. */
function extractCall(lines, startIdx) {
  const indent = lines[startIdx].match(/^\s*/)[0];
  const endRe = new RegExp(`^${indent}\\}\\)+;?\\s*$`);
  for (let j = startIdx + 1; j < Math.min(startIdx + 700, lines.length); j++) {
    if (endRe.test(lines[j])) return lines.slice(startIdx, j + 1).join('\n');
  }
  // Не нашли конец (нестандартное форматирование) — щедрое окно.
  return lines.slice(startIdx, startIdx + 150).join('\n');
}

/** Тело функции `name` из того же файла (для делегированных op'ов):
 *  до строки «}» на отступе объявления (без «;» — отсекает литералы). */
function extractFunction(lines, name) {
  const re = new RegExp(`function ${name}\\s*\\(`);
  const idx = lines.findIndex((l) => re.test(l));
  if (idx < 0) return '';
  const indent = lines[idx].match(/^\s*/)[0];
  const endRe = new RegExp(`^${indent}\\}\\s*$`);
  for (let j = idx + 1; j < Math.min(idx + 500, lines.length); j++) {
    if (endRe.test(lines[j])) return lines.slice(idx, j + 1).join('\n');
  }
  return lines.slice(idx, idx + 150).join('\n');
}

function collectRoutes() {
  const routes = [];
  for (const f of FILES) {
    const lines = fs.readFileSync(path.join(BACKEND, f), 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(ROUTE_START);
      if (!m) continue;
      const body = extractCall(lines, i);
      // Делегированный op (attackOp и т.п.): сейв живёт в его теле.
      const delegate = body.match(/=>\s*(\w+Op)\(/);
      const opBody = delegate ? extractFunction(lines, delegate[1]) : '';
      routes.push({
        file: f, line: i + 1, method: m[1].toUpperCase(), path: m[2],
        body: `${body}\n${opBody}`,
      });
    }
  }
  return routes;
}

const routes = collectRoutes();

describe('контракт: каждый мутирующий роут сохраняется до ответа', () => {
  it('сканер видит всю таблицу роутов (защита от тихой деградации)', () => {
    // На 07.08.2026 их 147; порог — страховка от «регексп сломался, роутов 0».
    assert.ok(routes.length >= 140, `найдено ${routes.length} роутов — сканер деградировал?`);
  });

  it('у каждого роута есть сохранение или осознанный whitelist', () => {
    const usedWhitelist = new Set();
    const offenders = [];
    for (const r of routes) {
      if (SAVE_RE.test(r.body)) continue;
      const key = `${r.method} ${r.path}`;
      const wl = WHITELIST.find((w) => w.route === key);
      if (wl && wl.marker.test(r.body)) { usedWhitelist.add(key); continue; }
      offenders.push(`${key} (${r.file}:${r.line})`);
    }
    assert.deepEqual(offenders, [],
      'роуты без сохранения и без whitelist:\n' + offenders.join('\n'));

    // Whitelist не должен протухать: каждая запись обязана быть использована.
    const stale = WHITELIST.filter((w) => !usedWhitelist.has(w.route)).map((w) => w.route);
    assert.deepEqual(stale, [],
      'протухшие записи whitelist (роут удалён или уже сохраняет сам — убери запись):\n' + stale.join('\n'));
  });

  it('регрессионный якорь: обменник осколков сохраняет (баг 07.08)', () => {
    const buy = routes.find((r) => r.path === '/api/world-boss/shop/buy');
    assert.ok(buy, 'роут обменника на месте');
    assert.match(buy.body, /markResult\(result\);\s*\/\/[^)]*?\n[\s\S]{0,300}await saveDataToDisk\(user\.id\)/,
      'markResult → await saveDataToDisk → return (образец buy-energy)');
  });
});
