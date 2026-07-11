/** Shop packages — shared catalog for ShopTab UI (server validates via packId). */
export const SHOP_PACKAGES = [
  { id: 'wood_pack', iconType: 'wood', name: 'Вязанка дерева', desc: '500 древесины', price: { gold: 300 }, give: { wood: 500 } },
  { id: 'stone_pack', iconType: 'stone', name: 'Партия камня', desc: '400 камня', price: { gold: 300 }, give: { stone: 400 } },
  { id: 'iron_pack', iconType: 'iron', name: 'Железный набор', desc: '350 железа', price: { gold: 400 }, give: { iron: 350 } },
  { id: 'resource_box', iconType: 'resourceBox', name: 'Ресурсный набор', desc: '220 дерева + 180 камня', price: { crystals: 20 }, give: { wood: 220, stone: 180 } },
  { id: 'material_starter', iconType: 'materialPack', name: 'Набор материалов', desc: 'Руда, древесина, пыль (раз в 3 дня)', price: { crystals: 35 }, give: { materials: true } },
  { id: 'hero_shards', iconType: 'summonCards', name: 'Карта призыва', desc: '+1 призыв в Алтаре', price: { gold: 800 }, give: { summonCards: 1 } },
  { id: 'xp_boost', iconType: 'xpScroll', name: 'Свиток опыта', desc: '+50 опыта Лорда', price: { gold: 400 }, give: { xp: 50 } },
];
