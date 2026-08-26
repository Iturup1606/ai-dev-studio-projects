#!/usr/bin/env node
/**
 * Таблица закрывшегося сезона: место, игрок, очки, награда.
 *
 * Данные берутся из /api/admin/season/previous — того же сборщика, по которому
 * раздаются призы, поэтому места в отчёте совпадут с местами в раздаче.
 * Награды считает rating-rewards.js: своей копии таблицы у отчёта нет.
 *
 * КЛЮЧ АДМИНИСТРАТОРА берётся ТОЛЬКО из окружения и никуда не пишется — ни в
 * файл отчёта, ни в вывод:
 *
 *   ADMIN_API_KEY=... node scripts/season-report.js
 *
 * Прод за вход-фильтром Vercel — добавьте выданную ссылку доступа:
 *   ADMIN_API_KEY=... SHARE=_vercel_share=XXXX node scripts/season-report.js
 *
 * Уже сохранённый ответ панели:
 *   node scripts/season-report.js --from-file prev.json
 */
const fs = require('fs');
const path = require('path');
const { rewardForPlace } = require('../rating-rewards');

const HOST = process.env.HOST || 'https://age-of-blood-tian38rus-gmailcoms-projects.vercel.app';
const LIMIT = Number(process.env.LIMIT) || 100;

const BOARDS = [
  { key: 'building', board: 'prosperity', title: 'Рейтинг застройки', scoreOf: (r) => r.prosperity, scoreLabel: 'Очки застройки' },
  { key: 'arena', board: 'pvp', title: 'Рейтинг арены', scoreOf: (r) => r.rating, scoreLabel: 'Рейтинг' },
];

const CARD_NAME = { mythic: 'мифическая карта', legendary: 'легендарная карта', epic: 'эпическая карта', rare: 'редкая карта' };

/** Награда одной строкой: «20 000 💎 + мифическая карта». */
function rewardText(board, place) {
  const r = rewardForPlace(board, place);
  if (!r) return '—';
  const parts = [];
  if (r.crystals) parts.push(`${r.crystals.toLocaleString('ru-RU')} 💎`);
  for (const [rarity, n] of Object.entries(r.cards || {})) {
    if (n > 0) parts.push(n > 1 ? `${n} × ${CARD_NAME[rarity] || rarity}` : (CARD_NAME[rarity] || rarity));
  }
  if (r.summonCards) parts.push(`${r.summonCards} карт призыва`);
  return parts.length ? parts.join(' + ') : '—';
}

async function fetchBoards() {
  const key = process.env.ADMIN_API_KEY;
  if (!key) {
    console.error('Не задан ADMIN_API_KEY. Запуск: ADMIN_API_KEY=... node scripts/season-report.js');
    process.exit(1);
  }
  const share = process.env.SHARE ? `&${process.env.SHARE}` : '';
  const url = `${HOST}/api/admin/season/previous?limit=${LIMIT}${share}`;
  const res = await fetch(url, { headers: { 'x-admin-key': key }, redirect: 'follow' });
  if (!res.ok) {
    console.error(`Сервер ответил ${res.status}. ${await res.text()}`);
    process.exit(1);
  }
  return res.json();
}

function renderTerminal(data) {
  const seasonId = data.previousSeasonId || 'неизвестен';
  console.log(`\nСезон: ${seasonId}${data.frozen ? '  (замороженный снимок)' : ''}`);
  console.log(`Просмотрено профилей: ${data.playersScanned ?? '—'}, с архивом: ${data.withArchive ?? '—'}\n`);

  for (const b of BOARDS) {
    const rows = data[b.key] || [];
    console.log(`\n=== ${b.title} — ${rows.length} игроков ===`);
    if (!rows.length) { console.log('(пусто)'); continue; }
    const pad = (s, n) => String(s).padEnd(n);
    console.log(`${pad('#', 4)}${pad('Игрок', 26)}${pad(b.scoreLabel, 16)}Награда`);
    rows.forEach((r, i) => {
      const place = i + 1;
      console.log(`${pad(place, 4)}${pad(r.lordName || r.userId, 26)}${pad((b.scoreOf(r) || 0).toLocaleString('ru-RU'), 16)}${rewardText(b.board, place)}`);
    });
  }
}

function renderHtml(data) {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const table = (b) => {
    const rows = data[b.key] || [];
    if (!rows.length) return `<h2>${b.title}</h2><p>Пусто.</p>`;
    const body = rows.map((r, i) => {
      const place = i + 1;
      return `<tr><td>${place}</td><td>${esc(r.lordName || r.userId)}</td><td>${(b.scoreOf(r) || 0).toLocaleString('ru-RU')}</td><td>${esc(rewardText(b.board, place))}</td></tr>`;
    }).join('\n');
    return `<h2>${b.title} <small>${rows.length} игроков</small></h2>
<table><thead><tr><th>Место</th><th>Игрок</th><th>${b.scoreLabel}</th><th>Награда</th></tr></thead><tbody>
${body}
</tbody></table>`;
  };
  return `<title>Итоги сезона</title>
<style>
 body{font:15px/1.5 system-ui,sans-serif;margin:2rem auto;max-width:900px;padding:0 1rem}
 table{border-collapse:collapse;width:100%;margin:1rem 0 2rem}
 th,td{border-bottom:1px solid #ddd;padding:.5rem .6rem;text-align:left}
 th{background:#f5f5f5}
 tr:nth-child(-n+3) td:first-child{font-weight:700}
 small{font-weight:400;color:#777}
</style>
<h1>Итоги сезона ${esc(data.previousSeasonId || '')}</h1>
<p>Профилей просмотрено: ${data.playersScanned ?? '—'}, с архивом сезона: ${data.withArchive ?? '—'}${data.frozen ? ' · замороженный снимок' : ''}</p>
${table(BOARDS[0])}
${table(BOARDS[1])}`;
}

(async () => {
  const fileArg = process.argv.indexOf('--from-file');
  const data = fileArg > -1
    ? JSON.parse(fs.readFileSync(process.argv[fileArg + 1], 'utf8'))
    : await fetchBoards();

  renderTerminal(data);

  const out = path.join(process.cwd(), 'season-report.html');
  fs.writeFileSync(out, renderHtml(data), 'utf8');
  const raw = path.join(process.cwd(), 'season-report.json');
  fs.writeFileSync(raw, JSON.stringify(data, null, 2), 'utf8');
  console.log(`\nТаблица: ${out}`);
  console.log(`Данные:  ${raw}   (ключа администратора в файлах нет)`);
})();
