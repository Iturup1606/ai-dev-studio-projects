// Репро по жалобе «на арене в разделе карта: при смене героев можно заново
// пройти карты». Живой сервер (child process, временный AOB_LOCAL_DATA_FILE —
// боевой game-data.json не трогаем): проходим этап карты, меняем боевой отряд
// (/api/hero/team/update) и проверяем, что
//   1) прогресс карты (mapProgress) и дневные отметки (mapDailyAttempts)
//      НЕ сбрасываются сменой отряда — ни на сервере, ни в ответе фронту;
//   2) повторный вход на пройденный сегодня этап отклоняется
//      (MAP_STAGE_DAILY_COMPLETED) — двойных наград нет;
//   3) следующий этап остаётся открытым (прогресс не потерян).
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 5600 + (process.pid % 400);
const BASE = `http://127.0.0.1:${PORT}`;
const USER_ID = 'guest_mapteam1';

function bootServer(tmpFile) {
  return spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(PORT),
      AOB_LOCAL_DATA_FILE: tmpFile,
      // Пустые строки: load-env не перезапишет, KV не подключится — file mode.
      KV_REST_API_URL: '',
      KV_REST_API_TOKEN: '',
      UPSTASH_REDIS_REST_URL: '',
      UPSTASH_REDIS_REST_TOKEN: '',
      VERCEL: '',
      AUTH_ALLOW_GUEST: '1',
      SESSION_SECRET: 'map-team-change-test-secret-0123456789abcdef',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function waitForServer(child, attempts = 120) {
  for (let i = 0; i < attempts; i += 1) {
    if (child.exitCode != null) throw new Error(`сервер завершился раньше времени (code ${child.exitCode})`);
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch { /* ещё не поднялся */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('сервер не поднялся за 60 секунд');
}

async function stopServer(child) {
  try { child.kill('SIGTERM'); } catch { /* уже умер */ }
  for (let i = 0; i < 40 && child.exitCode == null; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function api(pathName, body, token) {
  const res = await fetch(`${BASE}${pathName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* пустой ответ */ }
  return { status: res.status, json };
}

test('прогресс карты не сбрасывается сменой героев; реплей этапа в тот же день запрещён', { timeout: 240000 }, async (t) => {
  const tmpFile = path.join(os.tmpdir(), `aob-mapteam-${process.pid}.json`);
  t.after(() => { try { fs.rmSync(tmpFile, { force: true }); } catch { /* нет файла */ } });

  // ── Проход 1: свежий гость ──
  const child1 = bootServer(tmpFile);
  t.after(() => { try { child1.kill('SIGKILL'); } catch { /* уже умер */ } });
  await waitForServer(child1);
  const init1 = await api('/api/init', { userId: USER_ID, createGuest: true });
  assert.equal(init1.status, 200, `init: ${init1.status}`);
  const token = init1.json.sessionToken;
  const userId = init1.json.user.id;
  assert.ok(token, 'init вернул sessionToken');
  assert.ok(init1.json.user.battleTeam.length > 0, 'боевой отряд автособран');
  await stopServer(child1);

  // ── Между запусками: прокачиваем героев до lvl 80, чтобы победа на этапе
  // карты была гарантированной (тест про прогресс, не про баланс боя) ──
  const data = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  for (const h of data.users[userId].heroes) h.level = 80;
  fs.writeFileSync(tmpFile, JSON.stringify(data));

  // ── Проход 2: бой карты → смена отряда → попытка реплея ──
  const child2 = bootServer(tmpFile);
  t.after(() => { try { child2.kill('SIGKILL'); } catch { /* уже умер */ } });
  await waitForServer(child2);

  // Проходим этап 0 мира 0 (forest).
  const preview = await api('/api/battle/pve-preview', { userId, worldIdx: 0, stageIdx: 0 }, token);
  assert.equal(preview.status, 200, `preview: ${preview.status} ${JSON.stringify(preview.json)}`);
  const battle = await api('/api/battle/pve', { userId, worldIdx: 0, stageIdx: 0, battleId: preview.json.battleId }, token);
  assert.equal(battle.status, 200, `battle: ${battle.status} ${JSON.stringify(battle.json)}`);
  assert.equal(battle.json.result.winner, 'A', 'прокачанный отряд обязан выиграть этап 1 карты');

  const afterWin = battle.json.user;
  assert.equal(afterWin.mapProgress.forest, 1, 'победа открыла этап 2 (forest: 0 → 1)');
  assert.ok(
    (afterWin.mapDailyAttempts?.completed || []).includes('0:0'),
    'этап 0:0 отмечен как пройденный сегодня',
  );

  // ── Меняем боевой отряд (как игрок «при смене героев») ──
  const team = afterWin.battleTeam.filter(Boolean);
  const newTeam = [...team].reverse(); // перестановка = тоже смена состава
  const teamUpdate = await api('/api/hero/team/update', { userId, heroIds: newTeam }, token);
  assert.equal(teamUpdate.status, 200, `team/update: ${teamUpdate.status} ${JSON.stringify(teamUpdate.json)}`);

  // Прогресс карты в ответе фронту обязан пережить смену отряда.
  const afterSwap = teamUpdate.json.user;
  assert.equal(afterSwap.mapProgress.forest, 1, 'смена отряда сбросила mapProgress в ответе фронту');
  assert.ok(
    (afterSwap.mapDailyAttempts?.completed || []).includes('0:0'),
    'смена отряда стёрла дневную отметку этапа в ответе фронту',
  );

  // Серверное состояние — то же самое (свежий init по сессии).
  const reinit = await api('/api/init', { userId }, token);
  assert.equal(reinit.status, 200, `re-init: ${reinit.status}`);
  assert.equal(reinit.json.user.mapProgress.forest, 1, 'смена отряда сбросила mapProgress на сервере');
  assert.ok(
    (reinit.json.user.mapDailyAttempts?.completed || []).includes('0:0'),
    'смена отряда стёрла дневную отметку этапа на сервере',
  );

  // ── Реплей пройденного этапа в тот же день — запрещён (никаких двойных наград) ──
  const replay = await api('/api/battle/pve-preview', { userId, worldIdx: 0, stageIdx: 0 }, token);
  assert.equal(replay.status, 400, `реплей этапа: ${replay.status} ${JSON.stringify(replay.json)}`);
  assert.equal(replay.json.code, 'MAP_STAGE_DAILY_COMPLETED');

  // ── Прогресс не потерян: следующий этап открыт ──
  const next = await api('/api/battle/pve-preview', { userId, worldIdx: 0, stageIdx: 1 }, token);
  assert.equal(next.status, 200, `следующий этап должен быть доступен: ${next.status} ${JSON.stringify(next.json)}`);

  // ── Гонка: ДВА превью одного этапа и ДВА ПАРАЛЛЕЛЬНЫХ боя (Promise.all) —
  // как двойной клик/две вкладки. Дневная отметка ставится только ПОСЛЕ победы,
  // поэтому оба боя могут проскочить валидацию. Повторная награда за тот же
  // этап в тот же день — недопустима ни в одном исходе гонки.
  // (Награду смотрим в самом ответе: ресурсы карты — 2 случайных из 4,
  // поэтому по одному золоту судить нельзя.)
  const rewardSum = (r) => Object.values(r || {}).reduce((s, v) => s + (v || 0), 0);
  const p1 = await api('/api/battle/pve-preview', { userId, worldIdx: 0, stageIdx: 1 }, token);
  const p2 = await api('/api/battle/pve-preview', { userId, worldIdx: 0, stageIdx: 1 }, token);
  assert.equal(p1.status, 200);
  assert.equal(p2.status, 200);
  const [b1, b2] = await Promise.all([
    api('/api/battle/pve', { userId, worldIdx: 0, stageIdx: 1, battleId: p1.json.battleId }, token),
    api('/api/battle/pve', { userId, worldIdx: 0, stageIdx: 1, battleId: p2.json.battleId }, token),
  ]);
  const won = [b1, b2].filter((b) => b.status === 200 && b.json?.result?.winner === 'A');
  assert.ok(won.length >= 1, `хотя бы один бой выигран: ${JSON.stringify([b1.status, b2.status])}`);
  const rewarded = won.filter((b) => rewardSum(b.json.reward) > 0);
  assert.ok(
    rewarded.length <= 1,
    `двойная награда за этап 0:1 при параллельных боях: ${JSON.stringify(won.map((b) => b.json.reward))}`,
  );
});
