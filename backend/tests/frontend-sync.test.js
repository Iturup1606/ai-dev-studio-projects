const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SKILL_OVERRIDES } = require('../battle-effects');

const FRONTEND_SRC = path.join(__dirname, '..', '..', 'frontend', 'src');

// Фронтовый SKILL_OVERRIDES — ES-модуль, require недоступен: парсим исходник.
function parseFrontendSkillOverrides() {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'utils', 'battleEffects.js'), 'utf8');
  const map = {};
  const re = /['"](.+?)['"]:\s*\{\s*groundFx:\s*'([^']+)',\s*status:\s*(null|'[^']*'),\s*duration:\s*(\d+)\s*\}/g;
  let m;
  while ((m = re.exec(src))) {
    const key = m[1].replace(/\\'/g, "'");
    map[key] = {
      groundFx: m[2],
      status: m[3] === 'null' ? null : m[3].slice(1, -1),
      duration: Number(m[4]),
    };
  }
  return map;
}

function constStringValue(file, name) {
  const src = fs.readFileSync(file, 'utf8');
  const m = src.match(new RegExp(`${name}\\s*=\\s*'([^']+)'`));
  return m ? m[1] : null;
}

describe('frontend/backend sync — SKILL_OVERRIDES', () => {
  it('каждая запись backend/battle-effects.js есть на фронте с теми же groundFx/status/duration', () => {
    const frontend = parseFrontendSkillOverrides();
    assert.ok(Object.keys(frontend).length > 50, 'фронтовый SKILL_OVERRIDES должен распарситься');
    for (const [skillName, o] of Object.entries(SKILL_OVERRIDES)) {
      const f = frontend[skillName];
      assert.ok(f, `на фронте нет override для «${skillName}»`);
      assert.equal(f.groundFx, o.groundFx, `groundFx «${skillName}»`);
      assert.equal(f.status, o.status ?? null, `status «${skillName}»`);
      assert.equal(f.duration, o.duration ?? 0, `duration «${skillName}»`);
    }
  });
});

describe('frontend/backend sync — версии арта монстров', () => {
  it('MONSTER_ART_VER (backend) === MONSTER_BATTLE_ART_VERSION (frontend)', () => {
    const backendVer = constStringValue(path.join(__dirname, '..', 'pve-monsters.js'), 'MONSTER_ART_VER');
    const frontendVer = constStringValue(
      path.join(FRONTEND_SRC, 'components', 'BattleScene.jsx'), 'MONSTER_BATTLE_ART_VERSION');
    assert.ok(backendVer, 'MONSTER_ART_VER не найден в backend/pve-monsters.js');
    assert.ok(frontendVer, 'MONSTER_BATTLE_ART_VERSION не найден в BattleScene.jsx');
    assert.equal(frontendVer, backendVer,
      'версии арта монстров разъехались — арт в бою и на карте будет из разных кэшей');
  });
});
