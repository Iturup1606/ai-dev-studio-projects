/**
 * Research institute — permanent % bonuses, several tiers.
 * Extracted from server.js so tests and other modules can import without booting the server.
 */
const RESEARCH_NODES = [
  // ── Экономика ──
  { id:'production',  icon:'🌾', name:'Производство',       desc:'Доход всех ресурсов',       category:'economy', maxTier:5, costRes:'gold',  effectPerTier:0.06 },
  { id:'fortune',      icon:'💎', name:'Удача',              desc:'Больше алмазов из наград',   category:'economy', maxTier:5, costRes:'stone', effectPerTier:0.08 },
  { id:'excavation',   icon:'⛏️', name:'Раскопки',           desc:'Доход с территории',         category:'economy', maxTier:5, costRes:'stone', effectPerTier:0.07 },
  { id:'metallurgy',   icon:'⚙️', name:'Металлургия',        desc:'Пассивный доход железа',    category:'economy', maxTier:5, costRes:'iron',  effectPerTier:0.05 },
  // ── Военное дело ──
  { id:'combat_power', icon:'⚔️', name:'Боевая мощь',        desc:'Урон в бою',                 category:'military', maxTier:5, costRes:'gold',  effectPerTier:0.04 },
  { id:'defense',      icon:'🛡️', name:'Защита',             desc:'Больше HP отряда',           category:'military', maxTier:5, costRes:'gold',  effectPerTier:0.05 },
  { id:'precision',    icon:'🎯', name:'Точность',           desc:'Шанс критического удара',    category:'military', maxTier:5, costRes:'wood',  effectPerTier:0.05 },
  { id:'evasion',      icon:'💨', name:'Уклонение',          desc:'Шанс избежать удара',        category:'military', maxTier:5, costRes:'wood',  effectPerTier:0.05 },
  // ── Развитие ──
  { id:'construction', icon:'🔨', name:'Строительство',      desc:'Скидка на прокачку зданий',  category:'growth', maxTier:5, costRes:'wood',  effectPerTier:0.05 },
  { id:'training',     icon:'🎓', name:'Подготовка героев',  desc:'Скидка на прокачку героев и статов', category:'growth', maxTier:5, costRes:'wood',  effectPerTier:0.05 },
  { id:'expedition',   icon:'🚩', name:'Экспедиции',         desc:'Награда за поход героев',    category:'growth', maxTier:5, costRes:'stone', effectPerTier:0.08 },
];
const RESEARCH_CATEGORIES = [
  { id:'economy',  name:'Экономика',     icon:'🌾' },
  { id:'military', name:'Военное дело',  icon:'⚔️' },
  { id:'growth',   name:'Развитие',      icon:'📈' },
];
const RESEARCH_UNLOCK_CASTLE_LVL = 2; // институт открывается с 2 уровня Замка

function getResearchEffect(user, nodeId) {
  const tier = (user.research && user.research[nodeId]) || 0;
  const node = RESEARCH_NODES.find(n => n.id === nodeId);
  return node ? tier * node.effectPerTier : 0;
}

module.exports = { RESEARCH_NODES, RESEARCH_CATEGORIES, RESEARCH_UNLOCK_CASTLE_LVL, getResearchEffect };
