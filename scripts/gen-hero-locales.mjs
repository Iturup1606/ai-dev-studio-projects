#!/usr/bin/env node
// Генерация секции heroSkill в локалях из shared/heroes-config.json (+ переводы).
// en — канонические английские имена из конфига; ru/zh — из таблицы переводов.
import fs from 'node:fs';

const cfg = JSON.parse(fs.readFileSync('shared/heroes-config.json', 'utf8'));
// Таблица переводов — в репо (scripts/skill-translations.json); /tmp — легаси-фолбэк.
const trPath = fs.existsSync('scripts/skill-translations.json')
  ? 'scripts/skill-translations.json'
  : '/tmp/skill-translations.json';
const tr = JSON.parse(fs.readFileSync(trPath, 'utf8'));


// Перевод шаблонных механических описаний (генерируются в build-new-heroes-config).
const STATUS_WORDS = {
  burn: ['ожог', '灼烧'], slow: ['замедление', '减速'], freeze: ['заморозку', '冰冻'],
  stun: ['оглушение', '眩晕'], curse: ['проклятие', '诅咒'], bleed: ['кровотечение', '流血'],
  wither: ['иссушение', '凋零'], expose: ['уязвимость', '易伤'], shield: ['щит', '护盾'],
  regen: ['регенерацию', '再生'], fortify: ['крепость', '坚韧'], 'control immunity': ['иммунитет к контролю', '控制免疫'],
  vampirism: ['вампиризм', '吸血'], taunt: ['провокацию', '嘲讽'], 'attack up': ['усиление атаки', '攻击提升'],
  rage: ['ярость', '狂怒'],
};
function statusWord(en, locale) {
  const w = STATUS_WORDS[en];
  return w ? w[locale === 'ru' ? 0 : 1] : en;
}
function descOf(desc, locale) {
  if (!desc) return '';
  const idx = locale === 'ru' ? 0 : 1;
  let out = desc;
  out = out.replace(/Deal (\d+)% damage to all enemies/, (_, n) => [`Наносит ${n}% урона всем врагам`, `对所有敌人造成 ${n}% 伤害`][idx]);
  out = out.replace(/Deal (\d+)% damage to two enemies/, (_, n) => [`Наносит ${n}% урона двум врагам`, `对两名敌人造成 ${n}% 伤害`][idx]);
  out = out.replace(/Deal (\d+)% damage to the weakest enemy/, (_, n) => [`Наносит ${n}% урона врагу с наименьшим здоровьем`, `对最虚弱的敌人造成 ${n}% 伤害`][idx]);
  out = out.replace(/Deal (\d+)% damage to an enemy/, (_, n) => [`Наносит ${n}% урона одному врагу`, `对一名敌人造成 ${n}% 伤害`][idx]);
  out = out.replace(/Heal allies for (\d+)%/, (_, n) => [`Лечит союзников на ${n}%`, `治疗所有盟友 ${n}%`][idx]);
  out = out.replace(/Heal for (\d+)%/, (_, n) => [`Лечит на ${n}%`, `治疗 ${n}%`][idx]);
  // Список статусов — до ';' или '.': жадный (.+) склеивал последний статус
  // с хвостом («regen; cleanses debuffs.»), и он оставался английским.
  out = out.replace(/applies ([^.;]+)/, (_, list) => {
    const words = list.split(', ').map((w) => statusWord(w, locale));
    return [`накладывает: ${words.join(', ')}`, `施加：${words.join('、')}`][idx];
  });
  out = out.replace(/Shield allies for (\d+)% of max HP/, (_, n) => [`Даёт союзникам щит ${n}% от макс. здоровья`, `为盟友提供相当于生命上限 ${n}% 的护盾`][idx]);
  out = out.replace('cleanses debuffs', locale === 'ru' ? 'снимает дебаффы' : '净化减益');
  out = out.replace('dispels buffs', locale === 'ru' ? 'снимает баффы' : '驱散增益');
  out = out.replace(/revives a fallen ally with (\d+)% HP/, (_, n) => [`воскрешает павшего союзника с ${n}% здоровья`, `以${n}%生命复活一名阵亡盟友`][idx]);
  out = out.replace('Ultimate ability.', locale === 'ru' ? 'Ультимейт.' : '终极技能。');
  // Пассивные описания из battle-arena (короткие фразы) — точечные переводы.
  const PASSIVE_DESC = {
    'Heals 15% of damage dealt': ['Лечится на 15% от наносимого урона', '回复相当于伤害15%的生命'],
    '+30% damage to stunned/slowed targets': ['+30% урона по оглушённым и замедленным', '对眩晕和减速目标伤害+30%'],
    '+20% damage to enemies below 50% HP': ['+20% урона по врагам со здоровьем ниже 50%', '对生命低于50%的敌人伤害+20%'],
    '25% chance to slow on attack': ['25% шанс замедлить при атаке', '攻击时25%几率减速'],
    'While alive — team takes -10% damage': ['Пока жив — отряд получает на 10% меньше урона', '存活时全队受到伤害-10%'],
    '+25% damage when below 50% HP': ['+25% урона, когда здоровье ниже 50%', '生命低于50%时伤害+25%'],
    '+30% damage to debuffed targets': ['+30% урона по целям с дебаффами', '对有减益效果的目标伤害+30%'],
    'Heals all allies for 3% max HP each round': ['Лечит всех союзников на 3% от макс. здоровья каждый раунд', '每回合治疗所有盟友3%生命上限'],
    'While alive — team deals +12% damage': ['Пока жив — отряд наносит на 12% больше урона', '存活时全队伤害+12%'],
    '+20% crit chance': ['+20% к шансу крита', '暴击率+20%'],
    'Her damage heals the most wounded ally for 30%': ['Её урон лечит самого раненого союзника на 30%', '她的伤害为最虚弱的盟友治疗30%'],
    'When an ally dies, the whole team heals for 8% max HP': ['При гибели союзника отряд лечится на 8% от макс. здоровья', '盟友阵亡时，全队治疗8%生命上限'],
    'Reflects 18% of damage taken back to the attacker': ['Отражает 18% полученного урона обратно атакующему', '将受到伤害的18%反弹给攻击者'],
    'While alive, team takes -8% damage': ['Пока жив — отряд получает на 8% меньше урона', '存活时全队受到伤害-8%'],
    'Each attack grants a shield (10% of damage dealt)': ['Каждая атака даёт щит (10% от нанесённого урона)', '每次攻击获得相当于伤害10%的护盾'],
    '+25% damage to slowed and frozen targets': ['+25% урона по замедленным и замороженным', '对减速和冰冻目标伤害+25%'],
    '+25% damage to stunned and slowed targets': ['+25% урона по оглушённым и замедленным', '对眩晕和减速目标伤害+25%'],
    '+25% damage to cursed and withered targets': ['+25% урона по проклятым и иссушенным', '对诅咒和凋零目标伤害+25%'],
    '+25% damage to poisoned and cursed targets': ['+25% урона по отравленным и проклятым', '对中毒和诅咒目标伤害+25%'],
    '-8% incoming damage': ['−8% входящего урона', '受到伤害-8%'],
    'Team heals 3% max HP at round start': ['Отряд лечится на 3% от макс. здоровья в начале раунда', '回合开始时全队治疗3%生命上限'],
    '+15% crit chance': ['+15% к шансу крита', '暴击率+15%'],
    '-10% incoming damage': ['−10% входящего урона', '受到伤害-10%'],
    '+15% ATK when below 50% HP': ['+15% к атаке, когда здоровье ниже 50%', '生命低于50%时攻击+15%'],
    '+10% damage to slowed/stunned targets': ['+10% урона по замедленным и оглушённым', '对减速和眩晕目标伤害+10%'],
    '+20% damage to bleeding/burning targets': ['+20% урона по истекающим кровью и горящим', '对流血和灼烧目标伤害+20%'],
    'Heals 4% max HP per round': ['Лечится на 4% от макс. здоровья каждый раунд', '每回合治疗4%生命上限'],
    '+12% ATK while above 70% HP': ['+12% к атаке, пока здоровье выше 70%', '生命高于70%时攻击+12%'],
    'Takes 10% less damage': ['Получает на 10% меньше урона', '受到的伤害减少10%'],
    'Heals 5% of damage dealt': ['Лечится на 5% от наносимого урона', '回复相当于伤害5%的生命'],
    'Heals lowest HP ally for 3% of max HP each round': ['Лечит самого раненого союзника на 3% от макс. здоровья каждый раунд', '每回合治疗生命最低的盟友3%生命上限'],
    '+25% damage to targets below 30% HP': ['+25% урона по целям со здоровьем ниже 30%', '对生命低于30%的目标伤害+25%'],
    'Heals all allies for 2% max HP per round': ['Лечит всех союзников на 2% от макс. здоровья каждый раунд', '每回合治疗所有盟友2%生命上限'],
    'All allies deal +8% damage': ['Все союзники наносят на 8% больше урона', '所有盟友伤害+8%'],
    '+12% crit chance': ['+12% к шансу крита', '暴击率+12%'],
    '+6% extra damage to cursed enemies': ['+6% урона по проклятым врагам', '对诅咒的敌人伤害+6%'],
    // Пассивки пяти мификов донора (05.09) — точечные переводы, как выше.
    'While alive — the whole team takes 10% less damage, wreathed in the dragon-emperor’s protective flame.':
      ['Пока жив — весь отряд получает на 10% меньше урона под защитным пламенем дракона-императора', '存活时全队受到的伤害降低10%，笼罩在龙帝的守护之焰中'],
    'While alive — all allies deal more damage under the storm-king’s blessing.':
      ['Пока жив — все союзники наносят больше урона по благословению короля бури', '存活时所有盟友在风暴之王的祝福下造成更多伤害'],
    '+25% damage while below 50% HP; its touch unravels the living.':
      ['+25% урона при здоровье ниже 50%; его прикосновение расплетает живое', '生命低于50%时伤害+25%；它的触碰瓦解生灵'],
    'Each round heals the lowest-HP ally for 3% of max HP; her flame refuses to die.':
      ['Каждый раунд лечит союзника с наименьшим здоровьем на 3% от макс. здоровья; её пламя не желает угасать', '每回合治疗生命最低的盟友3%生命上限；她的火焰拒绝熄灭'],
    'Each round heals all allies as the living World-Tree blooms.':
      ['Каждый раунд лечит всех союзников, пока цветёт живое Мировое древо', '每回合治疗所有盟友，鲜活的世界树不断绽放'],
  };
  if (PASSIVE_DESC[out]) out = PASSIVE_DESC[out][idx];
  return out;
}

function entries(locale) {
  return cfg.heroes.map((h) => {
    const skills = (h.skills || []).map((s) => {
      if (locale === 'en') {
        return `      ${s.slot}: { name: ${JSON.stringify(s.name)}, desc: ${JSON.stringify(s.desc || '')} },`;
      }
      const t = tr[h.heroId]?.[s.slot - 1]?.[locale === 'ru' ? 0 : 1] || s.name;
      return `      ${s.slot}: { name: ${JSON.stringify(t)}, desc: ${JSON.stringify(descOf(s.desc || '', locale))} },`;
    }).join('\n');
    // Пассивка на уровне героя (heroSkill.<id>.passive.*): те же тексты, что у
    // слота 4, — ключ нужен UI, который показывает пассивку отдельно от навыков.
    let passiveLine = '';
    if (h.passive) {
      if (locale === 'en') {
        passiveLine = `\n      passive: { name: ${JSON.stringify(h.passive.name)}, desc: ${JSON.stringify(h.passive.desc || '')} },`;
      } else {
        const t = tr[h.heroId]?.[3]?.[locale === 'ru' ? 0 : 1] || h.passive.name;
        passiveLine = `\n      passive: { name: ${JSON.stringify(t)}, desc: ${JSON.stringify(descOf(h.passive.desc || '', locale))} },`;
      }
    }
    return `    ${h.heroId}: {\n${skills}${passiveLine}\n    },`;
  }).join('\n');
}

for (const locale of ['ru', 'en', 'zh']) {
  const p = `frontend/src/i18n/locales/${locale}.js`;
  let src = fs.readFileSync(p, 'utf8');
  const start = src.indexOf('  heroSkill: {');
  if (start < 0) { console.error(locale, 'нет секции heroSkill'); process.exit(1); }
  let depth = 0;
  let end = -1;
  const lines = src.slice(start).split('\n');
  let offset = start;
  for (let i = 0; i < lines.length; i += 1) {
    const L = lines[i];
    depth += (L.match(/\{/g) || []).length - (L.match(/\}/g) || []).length;
    if (i > 0 && depth === 0) { end = offset + L.length; break; }
    offset += L.length + 1;
  }
  if (end < 0) { console.error(locale, 'не найден конец секции'); process.exit(1); }
  const block = '  heroSkill: {\n' + entries(locale) + '\n  },';
  src = src.slice(0, start) + block + src.slice(end);
  fs.writeFileSync(p, src);
  console.log(locale, 'heroSkill перегенерирован:', cfg.heroes.length, 'героев');
}
