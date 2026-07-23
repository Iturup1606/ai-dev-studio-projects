#!/usr/bin/env node
// Мягкая обёртка для scripts/audit-battle-stance-bbox.py.
// Аудит геометрии боевых стоек требует python3 + Pillow; на машинах без них
// (локальная Windows, Vercel) шаг пропускается с предупреждением и НЕ валит
// сборку. Если python3 и Pillow на месте — аудит запускается как раньше,
// его код выхода пробрасывается (ошибки аудита по-прежнему блокируют build).
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const AUDIT = path.join(__dirname, 'audit-battle-stance-bbox.py');

function findPython() {
  for (const cmd of ['python3', 'python']) {
    const probe = spawnSync(cmd, ['-c', 'import PIL'], { stdio: 'pipe' });
    // Код 0 — интерпретатор есть и Pillow импортируется.
    // Заглушка Microsoft Store (Windows) падает с ненулевым кодом — пропускаем.
    if (probe.status === 0) return cmd;
  }
  return null;
}

const python = findPython();
if (!python) {
  console.warn('[audit-battle-stance-bbox] ПРОПУСК: python3/Pillow не найдены — аудит геометрии стоек пропущен, сборка продолжается.');
  process.exit(0);
}

const run = spawnSync(python, [AUDIT], { stdio: 'inherit' });
process.exit(run.status === null ? 1 : run.status);
