/** Shop packages — shared catalog for ShopTab UI (server validates via packId). */
export const SHOP_PACKAGES = [
  { id:'crystals_s', icon:'💎', name:'Мешок алмазов',       desc:'100 алмазов',              price:{ gold:500  }, give:{ crystals:100 }, isCrystalPurchase:true },
  { id:'crystals_m', icon:'💎', name:'Сундук алмазов',      desc:'300 алмазов',              price:{ gold:1200 }, give:{ crystals:300 }, isCrystalPurchase:true },
  { id:'crystals_l', icon:'💎', name:'Клад алмазов',        desc:'700 алмазов + 100 🪙',     price:{ gold:2500 }, give:{ crystals:700, gold:100 }, isCrystalPurchase:true },
  { id:'wood_pack',  icon:'🪵', name:'Вязанка дерева',      desc:'500 древесины',            price:{ gold:300  }, give:{ wood:500 } },
  { id:'stone_pack', icon:'🪨', name:'Партия камня',        desc:'400 камня',                price:{ gold:300  }, give:{ stone:400 } },
  { id:'iron_pack',  icon:'⚙️', name:'Железный набор',      desc:'350 железа',               price:{ gold:400  }, give:{ iron:350 } },
  { id:'resource_box',icon:'📦',name:'Ресурсный набор',     desc:'300 🪙 + 200 🪵 + 150 🪨', price:{ crystals:20 }, give:{ gold:300, wood:200, stone:150 } },
  { id:'material_starter', icon:'🧪', name:'Набор материалов', desc:'Руда, древесина, пыль (раз в 3 дня)', price:{ crystals:35 }, give:{ materials:true } },
  { id:'hero_shards', icon:'🃏', name:'Карта призыва',      desc:'+1 призыв в Алтаре',       price:{ gold:800  }, give:{ summonCards:1 } },
  { id:'xp_boost',  icon:'⚡', name:'Свиток опыта',        desc:'+50 опыта Лорда',          price:{ gold:400  }, give:{ xp:50 } },
];
