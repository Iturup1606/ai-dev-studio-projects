// ============================================================
//  ЭПОХА КРОВИ — Backend (Node.js + Express, in-memory + автосохранение)
//  Зависимости: только express и cors — ничего лишнего!
//  Прогресс сохраняется в файл game-data.json рядом с server.js,
//  поэтому перезапуск сервера больше не стирает героев и ресурсы.
// ============================================================
const express = require('express');
const cors    = require('cors');
const fs      = require('fs');
const path    = require('path');
const {
  CRAFT_RECIPES, RECIPE_BY_ID, enrichRecipe,
  calcEquipStatBonus, aggregateEquipSpecials,
} = require('./equipment-data');

const app = express();
app.use(cors());
app.use(express.json());

// Статика: иконки снаряжения и прочие /images/* (из public или из собранного dist)
const imageDirs = [
  path.join(__dirname, '../frontend/public/images'),
  path.join(__dirname, '../frontend/dist/images'),
];
for (const dir of imageDirs) {
  if (fs.existsSync(dir)) {
    app.use('/images', express.static(dir));
    break;
  }
}

// ============================================================
//  СПРАВОЧНИКИ
// ============================================================
const BUILDINGS_META = {
  kazarma:         { basePrice: 160, resource: 'gold' },
  kuznitsa:        { basePrice: 190, resource: 'wood' },
  akademiya:       { basePrice: 230, resource: 'gold' },
  sokrovischnitsa: { basePrice: 300, resource: 'stone' },
  laboratoriya:    { basePrice: 270, resource: 'crystals' },
  arena:           { basePrice: 200, resource: 'gold' },
};
const MAX_BUILDING_LEVEL = 20;

function upgradeCost(building, level) {
  return Math.round(BUILDINGS_META[building].basePrice * Math.pow(1.42, level));
}

// ── Таймеры прокачки: длительность растёт с уровнем, ускоряется алмазами ──
function buildingUpgradeDuration(level) { return 30 * level; }               // секунды
function castleUpgradeDuration(castleLevel) { return 600 * castleLevel; }    // секунды
function researchUpgradeDuration(tier) { return 300 * (tier + 1); }          // секунды
function speedupCost(secondsRemaining) {
  return Math.max(5, Math.ceil(secondsRemaining / 60) * 2); // 2 алмаза за минуту ожидания, минимум 5
}

// ── Лимит боёв на Арене: 12 максимум, +1 каждые 5 минут ──
const ARENA_ENERGY_MAX = 12;
const ARENA_ENERGY_REGEN_MS = 5 * 60 * 1000;
function getArenaEnergy(user) {
  if (user.arenaEnergy === undefined) { user.arenaEnergy = ARENA_ENERGY_MAX; user.arenaEnergyUpdatedAt = Date.now(); }
  if (user.arenaEnergy >= ARENA_ENERGY_MAX) return ARENA_ENERGY_MAX;
  const elapsed = Date.now() - (user.arenaEnergyUpdatedAt || Date.now());
  const regen = Math.floor(elapsed / ARENA_ENERGY_REGEN_MS);
  if (regen > 0) {
    user.arenaEnergy = Math.min(ARENA_ENERGY_MAX, user.arenaEnergy + regen);
    user.arenaEnergyUpdatedAt += regen * ARENA_ENERGY_REGEN_MS;
  }
  return user.arenaEnergy;
}
function msUntilNextArenaEnergy(user) {
  if (getArenaEnergy(user) >= ARENA_ENERGY_MAX) return 0;
  return ARENA_ENERGY_REGEN_MS - (Date.now() - user.arenaEnergyUpdatedAt);
}

// Если таймер истёк — применяем результат и освобождаем очередь. Вызывается перед любой проверкой "занято ли".
function autoClaimConstruction(user) {
  const q = user.constructionQueue;
  if (!q || Date.now() < q.finishAt) return null;
  if (q.type === 'building') user.buildings[q.key].level = q.targetLevel;
  else if (q.type === 'castle') user.castleLevel = q.targetLevel;
  user.constructionQueue = null;
  return q;
}
function autoClaimResearch(user) {
  const q = user.researchQueue;
  if (!q || Date.now() < q.finishAt) return null;
  user.research = user.research || {};
  user.research[q.nodeId] = q.targetTier;
  user.researchQueue = null;
  return q;
}

const HERO_TEMPLATES = [
  { id: 'bronislav', name: 'Бронислав Щит', maxStars: 5, tier: 2, element: 'neutral', base: { str:11,int:6,sta:17,agi:7,acc:8 }, skills: [{ slot:1, icon:'🛡️', name:'Стальной Блок', unlockLevel:1 }, { slot:2, icon:'⚔️', name:'Щит Родины', unlockLevel:1 }, { slot:3, icon:'🪨', name:'Каменная Кожа', unlockLevel:30 }, { slot:4, icon:'🌋', name:'Гнев Горы', unlockLevel:40 }] },
  { id: 'zhdan', name: 'Ждан Лучник', maxStars: 5, tier: 2, element: 'lightning', base: { str:7,int:7,sta:8,agi:14,acc:15 }, skills: [{ slot:1, icon:'🏹', name:'Меткий Выстрел', unlockLevel:1 }, { slot:2, icon:'💨', name:'Быстрая Очередь', unlockLevel:1 }, { slot:3, icon:'🌿', name:'Ядовитая Стрела', unlockLevel:30 }, { slot:4, icon:'🌪️', name:'Вихрь Стрел', unlockLevel:40 }] },
  { id: 'istoma', name: 'Истома Целитель', maxStars: 5, tier: 2, element: 'ice', base: { str:7,int:14,sta:11,agi:9,acc:10 }, skills: [{ slot:1, icon:'💧', name:'Живая Вода', unlockLevel:1 }, { slot:2, icon:'🔵', name:'Ледяные Путы', unlockLevel:1 }, { slot:3, icon:'🌊', name:'Прилив Сил', unlockLevel:30 }, { slot:4, icon:'🌀', name:'Волна Исцеления', unlockLevel:40 }] },
  { id: 'ogneslav', name: 'Огнеслав Всадник', maxStars: 5, tier: 3, element: 'fire', base: { str:18,int:7,sta:14,agi:17,acc:13 }, skills: [{ slot:1, icon:'🐎', name:'Кавалерийский Таран', unlockLevel:1 }, { slot:2, icon:'🌪️', name:'Вихревая Атака', unlockLevel:1 }, { slot:3, icon:'🔥', name:'Пламенный Копьё', unlockLevel:30 }, { slot:4, icon:'👑', name:'Маршал Бури', unlockLevel:40 }] },
  { id: 'mlada', name: 'Млада Пламень', maxStars: 5, tier: 3, element: 'ice', base: { str:8,int:20,sta:10,agi:13,acc:15 }, skills: [{ slot:1, icon:'🔮', name:'Шаровая Молния', unlockLevel:1 }, { slot:2, icon:'🌙', name:'Лунная Пелена', unlockLevel:1 }, { slot:3, icon:'💫', name:'Звёздный Ливень', unlockLevel:30 }, { slot:4, icon:'✨', name:'Астральный Взрыв', unlockLevel:40 }] },
  { id: 'zvenislava', name: 'Звенислава Стрела', maxStars: 5, tier: 3, element: 'neutral', base: { str:9,int:11,sta:10,agi:19,acc:20 }, skills: [{ slot:1, icon:'🏹', name:'Выстрел Сквозь', unlockLevel:1 }, { slot:2, icon:'🌿', name:'Отравленный Клинок', unlockLevel:1 }, { slot:3, icon:'🦅', name:'Орлиный Взор', unlockLevel:30 }, { slot:4, icon:'💀', name:'Казнь', unlockLevel:40 }] },
  { id: 'vseslav', name: 'Всеслав Тень', maxStars: 5, tier: 3, element: 'neutral', base: { str:15,int:13,sta:11,agi:18,acc:16 }, skills: [{ slot:1, icon:'🗡️', name:'Удар из Тени', unlockLevel:1 }, { slot:2, icon:'🌑', name:'Тёмный Шаг', unlockLevel:1 }, { slot:3, icon:'💀', name:'Отравленный Клинок', unlockLevel:30 }, { slot:4, icon:'🌀', name:'Вихрь Теней', unlockLevel:40 }] },
  { id: 'svetozar', name: 'Серафина Свет', maxStars: 10, tier: 4, element: 'fire', base: { str:10,int:25,sta:14,agi:16,acc:19 }, skills: [{ slot:1, icon:'⚡', name:'Удар Рассвета', unlockLevel:1 }, { slot:2, icon:'🌟', name:'Ореол Света', unlockLevel:1 }, { slot:3, icon:'✨', name:'Небесное Пламя', unlockLevel:30 }, { slot:4, icon:'👑', name:'Воля Небес', unlockLevel:40 }] },
  { id: 'yaroslav', name: 'Ярослав Гром', maxStars: 10, tier: 4, element: 'lightning', base: { str:24,int:10,sta:20,agi:23,acc:15 }, skills: [{ slot:1, icon:'🗡️', name:'Удар Грозы', unlockLevel:1 }, { slot:2, icon:'💢', name:'Боевой Клич', unlockLevel:1 }, { slot:3, icon:'⚡', name:'Гром и Молния', unlockLevel:30 }, { slot:4, icon:'🌩️', name:'Буря Войны', unlockLevel:40 }] },
  { id: 'miroslava', name: 'Малазар Демон', maxStars: 10, tier: 4, element: 'neutral', base: { str:23,int:11,sta:26,agi:9,acc:11 }, skills: [{ slot:1, icon:'😈', name:'Демонический Рывок', unlockLevel:1 }, { slot:2, icon:'🔴', name:'Аура Хаоса', unlockLevel:1 }, { slot:3, icon:'🌑', name:'Тёмное Сердце', unlockLevel:30 }, { slot:4, icon:'👹', name:'Гнев Бездны', unlockLevel:40 }] },
  { id: 'bog_yarosti', name: 'Бог Ярости Секиры', maxStars: 10, tier: 5, element: 'lightning', base: { str:29,int:12,sta:28,agi:16,acc:14 }, skills: [{ slot:1, icon:'🪓', name:'Ярость Секиры', unlockLevel:1 }, { slot:2, icon:'⚡', name:'Громовой Раскол', unlockLevel:1 }, { slot:3, icon:'🛡️', name:'Гранитная Кожа', unlockLevel:30 }, { slot:4, icon:'🌩️', name:'Гнев Громовержца', unlockLevel:40 }] },
  { id: 'gromovaya_pech', name: 'Громовая Печь', maxStars: 10, tier: 5, element: 'fire', base: { str:10,int:32,sta:19,agi:16,acc:21 }, skills: [{ slot:1, icon:'🔥', name:'Горнило Силы', unlockLevel:1 }, { slot:2, icon:'🌋', name:'Извержение', unlockLevel:1 }, { slot:3, icon:'✨', name:'Раскалённый Оплот', unlockLevel:30 }, { slot:4, icon:'💥', name:'Взрыв Горнила', unlockLevel:40 }] },
  { id: 'brynhilda', name: 'Брюнхильда', maxStars: 10, tier: 5, element: 'lightning', base: { str:28,int:11,sta:18,agi:27,acc:17 }, skills: [{ slot:1, icon:'🐴', name:'Валькирийский Натиск', unlockLevel:1 }, { slot:2, icon:'⚡', name:'Удар Молнии', unlockLevel:1 }, { slot:3, icon:'🌪️', name:'Ветер Войны', unlockLevel:30 }, { slot:4, icon:'🦅', name:'Крылья Валькирии', unlockLevel:40 }] },
  { id: 'boginia_voiny', name: 'Богиня Войны', maxStars: 10, tier: 5, element: 'fire', base: { str:21,int:27,sta:15,agi:19,acc:21 }, skills: [{ slot:1, icon:'⚔️', name:'Клятва Победы', unlockLevel:1 }, { slot:2, icon:'🌟', name:'Божественный Меч', unlockLevel:1 }, { slot:3, icon:'🛡️', name:'Покровительство', unlockLevel:30 }, { slot:4, icon:'👸', name:'Суд Богини', unlockLevel:40 }] },
  { id: 'kuklovod', name: 'Кукловод Бездны', maxStars: 10, tier: 5, element: 'neutral', base: { str:8,int:31,sta:13,agi:18,acc:27 }, skills: [{ slot:1, icon:'🪆', name:'Нити Судьбы', unlockLevel:1 }, { slot:2, icon:'🌑', name:'Марионетка', unlockLevel:1 }, { slot:3, icon:'🕷️', name:'Паутина Хаоса', unlockLevel:30 }, { slot:4, icon:'💀', name:'Оборвать Нити', unlockLevel:40 }] },
  { id: 'zhelezny_shon', name: 'Железный Шон', maxStars: 10, tier: 5, element: 'neutral', base: { str:23,int:13,sta:41,agi:9,acc:13 }, skills: [{ slot:1, icon:'🦾', name:'Железный Кулак', unlockLevel:1 }, { slot:2, icon:'🛡️', name:'Стена из Стали', unlockLevel:1 }, { slot:3, icon:'⛓️', name:'Железные Цепи', unlockLevel:30 }, { slot:4, icon:'🌋', name:'Несокрушимый', unlockLevel:40 }] },
  { id: 'mudry_mag', name: 'Мудрый Маг', maxStars: 10, tier: 5, element: 'neutral', base: { str:9,int:33,sta:17,agi:16,acc:22 }, skills: [{ slot:1, icon:'📖', name:'Тайные Знания', unlockLevel:1 }, { slot:2, icon:'✨', name:'Аркановый Залп', unlockLevel:1 }, { slot:3, icon:'🌀', name:'Волшебный Щит', unlockLevel:30 }, { slot:4, icon:'💫', name:'Откровение Мудрости', unlockLevel:40 }] },
  { id: 'devyatihvostaya', name: 'Девятихвостая Лиса', maxStars: 10, tier: 5, element: 'ice', base: { str:10,int:27,sta:15,agi:24,acc:22 }, skills: [{ slot:1, icon:'🦊', name:'Лисья Магия', unlockLevel:1 }, { slot:2, icon:'🌕', name:'Лунный Обман', unlockLevel:1 }, { slot:3, icon:'💜', name:'Чары Лисы', unlockLevel:30 }, { slot:4, icon:'🌙', name:'Девять Хвостов', unlockLevel:40 }] },
  { id: 'rytsar_zari', name: 'Рыцарь Зари', maxStars: 10, tier: 5, element: 'fire', base: { str:25,int:14,sta:29,agi:16,acc:15 }, skills: [{ slot:1, icon:'☀️', name:'Доспехи Рассвета', unlockLevel:1 }, { slot:2, icon:'⚔️', name:'Рассветный Удар', unlockLevel:1 }, { slot:3, icon:'🌅', name:'Свет Исцеления', unlockLevel:30 }, { slot:4, icon:'🌞', name:'Восход Победы', unlockLevel:40 }] },
  { id: 'povelitel_haosa', name: 'Повелитель Хаоса', maxStars: 10, tier: 5, element: 'neutral', base: { str:16,int:30,sta:17,agi:17,acc:20 }, skills: [{ slot:1, icon:'🔴', name:'Аура Хаоса', unlockLevel:1 }, { slot:2, icon:'💥', name:'Вихрь Хаоса', unlockLevel:1 }, { slot:3, icon:'🌀', name:'Разрыв Реальности', unlockLevel:30 }, { slot:4, icon:'🌌', name:'Конец Порядка', unlockLevel:40 }] },
  { id: 'vedma_char', name: 'Ведьма Чар', maxStars: 10, tier: 5, element: 'neutral', base: { str:8,int:29,sta:12,agi:21,acc:28 }, skills: [{ slot:1, icon:'🍄', name:'Зелье Слабости', unlockLevel:1 }, { slot:2, icon:'💜', name:'Проклятие Чар', unlockLevel:1 }, { slot:3, icon:'🕸️', name:'Сглаз', unlockLevel:30 }, { slot:4, icon:'💀', name:'Зелье Смерти', unlockLevel:40 }] },
  { id: 'svet_slavy', name: 'Свет Славы', maxStars: 10, tier: 5, element: 'fire', base: { str:15,int:22,sta:32,agi:12,acc:16 }, skills: [{ slot:1, icon:'🌟', name:'Ореол Защиты', unlockLevel:1 }, { slot:2, icon:'☀️', name:'Луч Света', unlockLevel:1 }, { slot:3, icon:'🛡️', name:'Стена Света', unlockLevel:30 }, { slot:4, icon:'👼', name:'Слава Небес', unlockLevel:40 }] },
  { id: 'koroleva_morgana', name: 'Королева Моргана', maxStars: 10, tier: 5, element: 'neutral', base: { str:14,int:28,sta:25,agi:13,acc:18 }, skills: [{ slot:1, icon:'👑', name:'Власть Королевы', unlockLevel:1 }, { slot:2, icon:'🌑', name:'Тёмный Приговор', unlockLevel:1 }, { slot:3, icon:'🗡️', name:'Тронный Щит', unlockLevel:30 }, { slot:4, icon:'🌌', name:'Ночь Морганы', unlockLevel:40 }] },
  { id: 'prizrachny_klinok', name: 'Призрачный Клинок', maxStars: 10, tier: 5, element: 'neutral', base: { str:28,int:13,sta:12,agi:30,acc:25 }, skills: [{ slot:1, icon:'👻', name:'Призрачный Шаг', unlockLevel:1 }, { slot:2, icon:'🗡️', name:'Удар из Ниоткуда', unlockLevel:1 }, { slot:3, icon:'🌑', name:'Тень Смерти', unlockLevel:30 }, { slot:4, icon:'💀', name:'Финальная Тень', unlockLevel:40 }] },
  { id: 'hranitel_bezdny', name: 'Хранитель Бездны', maxStars: 10, tier: 5, element: 'neutral', base: { str:16,int:22,sta:35,agi:10,acc:15 }, skills: [{ slot:1, icon:'🌀', name:'Врата Бездны', unlockLevel:1 }, { slot:2, icon:'⛓️', name:'Цепи Бездны', unlockLevel:1 }, { slot:3, icon:'🌑', name:'Поглощение', unlockLevel:30 }, { slot:4, icon:'💀', name:'Засасывание в Бездну', unlockLevel:40 }] },
  { id: 'povelitel_drakonov', name: 'Повелитель Драконов', maxStars: 10, tier: 5, element: 'fire', base: { str:23,int:27,sta:16,agi:24,acc:19 }, skills: [{ slot:1, icon:'🐉', name:'Зов Дракона', unlockLevel:1 }, { slot:2, icon:'🔥', name:'Дыхание Огня', unlockLevel:1 }, { slot:3, icon:'🌋', name:'Чешуя Дракона', unlockLevel:30 }, { slot:4, icon:'💥', name:'Ярость Дракона', unlockLevel:40 }] },
  { id: 'bozhestvenny_strazh', name: 'Божественный Страж', maxStars: 10, tier: 5, element: 'fire', base: { str:16,int:24,sta:32,agi:10,acc:15 }, skills: [{ slot:1, icon:'✝️', name:'Божественная Аура', unlockLevel:1 }, { slot:2, icon:'🛡️', name:'Щит Веры', unlockLevel:1 }, { slot:3, icon:'💫', name:'Благословение', unlockLevel:30 }, { slot:4, icon:'👼', name:'Суд Небес', unlockLevel:40 }] },
  { id: 'pavshaya_princessa', name: 'Падшая Принцесса', maxStars: 10, tier: 5, element: 'ice', base: { str:10,int:30,sta:16,agi:20,acc:22 }, skills: [{ slot:1, icon:'🌙', name:'Звёздная Пыль', unlockLevel:1 }, { slot:2, icon:'💫', name:'Падающие Звёзды', unlockLevel:1 }, { slot:3, icon:'🌌', name:'Небесная Милость', unlockLevel:30 }, { slot:4, icon:'👸', name:'Ночь Принцессы', unlockLevel:40 }] },
  { id: 'krovavyy_berserk', name: 'Кровавый Берсерк', maxStars: 10, tier: 5, element: 'fire', base: { str:31,int:8,sta:25,agi:21,acc:13 }, skills: [{ slot:1, icon:'💢', name:'Берсеркерская Ярость', unlockLevel:1 }, { slot:2, icon:'🔴', name:'Кровавый Вихрь', unlockLevel:1 }, { slot:3, icon:'🩸', name:'Кровавая Жажда', unlockLevel:30 }, { slot:4, icon:'💀', name:'Последняя Ярость', unlockLevel:40 }] },
  { id: 'korol_mertvyh', name: 'Король Мёртвых', maxStars: 10, tier: 5, element: 'neutral', base: { str:11,int:31,sta:15,agi:15,acc:26 }, skills: [{ slot:1, icon:'💀', name:'Армия Мертвецов', unlockLevel:1 }, { slot:2, icon:'🦴', name:'Волна Смерти', unlockLevel:1 }, { slot:3, icon:'🌑', name:'Некромантия', unlockLevel:30 }, { slot:4, icon:'☠️', name:'Конец Эпохи', unlockLevel:40 }] },
  { id: 'vladyka_shtormov', name: 'Владыка Штормов', maxStars: 10, tier: 5, element: 'lightning', base: { str:20,int:28,sta:15,agi:26,acc:21 }, skills: [{ slot:1, icon:'⛈️', name:'Аура Шторма', unlockLevel:1 }, { slot:2, icon:'🌪️', name:'Торнадо', unlockLevel:1 }, { slot:3, icon:'⚡', name:'Цепная Молния', unlockLevel:30 }, { slot:4, icon:'🌩️', name:'Конец Света', unlockLevel:40 }] },
  { id: 'kuznechny_grom', name: 'Кузнечный Гром', maxStars: 10, tier: 4, element: 'fire', base: { str:16,int:8,sta:35,agi:12,acc:13 }, skills: [{ slot:1, icon:'🔨', name:'Молот Кузни', unlockLevel:1 }, { slot:2, icon:'🛡️', name:'Наковальня Щита', unlockLevel:1 }, { slot:3, icon:'🔥', name:'Раскалённый Панцирь', unlockLevel:30 }, { slot:4, icon:'⚒️', name:'Гнев Кузнеца', unlockLevel:40 }] },
  { id: 'ledyanaya_strazha', name: 'Ледяная Стража', maxStars: 10, tier: 4, element: 'ice', base: { str:8,int:34,sta:14,agi:14,acc:16 }, skills: [{ slot:1, icon:'❄️', name:'Ледяной Укол', unlockLevel:1 }, { slot:2, icon:'🧊', name:'Морозная Пелена', unlockLevel:1 }, { slot:3, icon:'🌨️', name:'Вьюга', unlockLevel:30 }, { slot:4, icon:'⛄', name:'Вечная Мерзлота', unlockLevel:40 }] },
  { id: 'sokoliny_glaz', name: 'Соколиный Глаз', maxStars: 10, tier: 4, element: 'lightning', base: { str:10,int:12,sta:14,agi:26,acc:26 }, skills: [{ slot:1, icon:'🏹', name:'Соколиный Взор', unlockLevel:1 }, { slot:2, icon:'🦅', name:'Пикирующий Удар', unlockLevel:1 }, { slot:3, icon:'💨', name:'Ветер Охоты', unlockLevel:30 }, { slot:4, icon:'🎯', name:'Смертельная Точность', unlockLevel:40 }] },
  { id: 'burevoy_veter', name: 'Буревой Ветер', maxStars: 10, tier: 4, element: 'lightning', base: { str:24,int:10,sta:16,agi:24,acc:14 }, skills: [{ slot:1, icon:'🐎', name:'Штормовой Разгон', unlockLevel:1 }, { slot:2, icon:'🌬️', name:'Порыв Бури', unlockLevel:1 }, { slot:3, icon:'⚡', name:'Молниеносный Наскок', unlockLevel:30 }, { slot:4, icon:'🌀', name:'Вихрь Ветров', unlockLevel:40 }] },
  { id: 'tihaya_smert', name: 'Тихая Смерть', maxStars: 10, tier: 4, element: 'neutral', base: { str:22,int:10,sta:13,agi:22,acc:21 }, skills: [{ slot:1, icon:'🗡️', name:'Безмолвный Клинок', unlockLevel:1 }, { slot:2, icon:'🌑', name:'Шаг во Тьме', unlockLevel:1 }, { slot:3, icon:'💀', name:'Смертельный Укол', unlockLevel:30 }, { slot:4, icon:'⚰️', name:'Тихая Жатва', unlockLevel:40 }] },
  { id: 'strannik_pustoshei', name: 'Странник Пустошей', maxStars: 10, tier: 4, element: 'neutral', base: { str:17,int:17,sta:17,agi:17,acc:17 }, skills: [{ slot:1, icon:'🥾', name:'Шаг Странника', unlockLevel:1 }, { slot:2, icon:'🌵', name:'Дух Пустоши', unlockLevel:1 }, { slot:3, icon:'☀️', name:'Стойкость Пустыни', unlockLevel:30 }, { slot:4, icon:'🧭', name:'Зов Странствий', unlockLevel:40 }] },
  { id: 'klinok_rassveta', name: 'Клинок Рассвета', maxStars: 10, tier: 4, element: 'fire', base: { str:28,int:8,sta:18,agi:16,acc:12 }, skills: [{ slot:1, icon:'⚔️', name:'Рассветный Разруб', unlockLevel:1 }, { slot:2, icon:'🌅', name:'Первый Луч', unlockLevel:1 }, { slot:3, icon:'🔥', name:'Пламя Зари', unlockLevel:30 }, { slot:4, icon:'☀️', name:'Клинок Солнца', unlockLevel:40 }] },
  { id: 'ognenny_strazh', name: 'Огненный Страж', maxStars: 10, tier: 4, element: 'fire', base: { str:18,int:10,sta:34,agi:9,acc:11 }, skills: [{ slot:1, icon:'🔥', name:'Пылающий Щит', unlockLevel:1 }, { slot:2, icon:'🌋', name:'Огненная Стена', unlockLevel:1 }, { slot:3, icon:'🛡️', name:'Несгораемый Панцирь', unlockLevel:30 }, { slot:4, icon:'☄️', name:'Огненный Гнев', unlockLevel:40 }] },
  { id: 'boginya_boya', name: 'Богиня Боя', maxStars: 10, tier: 5, element: 'fire', base: { str:31,int:13,sta:18,agi:23,acc:17 }, skills: [{ slot:1, icon:'👊', name:'Кулак Богини', unlockLevel:1 }, { slot:2, icon:'🔥', name:'Пламенный Удар', unlockLevel:1 }, { slot:3, icon:'💥', name:'Ярость Воина', unlockLevel:30 }, { slot:4, icon:'🌋', name:'Божественный Гнев', unlockLevel:40 }] },
];

// ── Отряды врагов: те же герои каталога, сборка меняется с уровнем сложности ──
const ENEMY_SQUAD_ROTATIONS = [
  ['bronislav', 'zhdan', 'istoma'],
  ['ogneslav', 'mlada', 'vseslav'],
  ['zvenislava', 'kuznechny_grom', 'yaroslav'],
  ['ledyanaya_strazha', 'sokoliny_glaz', 'burevoy_veter'],
  ['klinok_rassveta', 'ognenny_strazh', 'strannik_pustoshei'],
  ['gromovaya_pech', 'brynhilda', 'rytsar_zari'],
  ['kuklovod', 'vedma_char', 'koroleva_morgana'],
  ['povelitel_haosa', 'krovavyy_berserk', 'vladyka_shtormov'],
  ['bog_yarosti', 'korol_mertvyh', 'povelitel_drakonov'],
  ['boginia_voiny', 'bozhestvenny_strazh', 'boginya_boya'],
];

function pveDifficulty(user, ctx = {}) {
  if (ctx.worldIdx != null && ctx.stageIdx != null) return ctx.worldIdx * 10 + ctx.stageIdx + 1;
  if (ctx.floor != null) return ctx.floor;
  if (ctx.waveNum != null) return 3 + ctx.waveNum * 2;
  return Math.max(0, user.pveTier ?? user.wins ?? 0);
}

function enemyCountForDifficulty(d, ctx = {}) {
  if (ctx.forceCount != null) return ctx.forceCount;
  if (ctx.isBoss) return 3;
  if (d <= 3) return 1;
  if (d <= 10) return 2;
  return 3;
}

function maxHeroTierForDifficulty(d) {
  if (d < 5) return 2;
  if (d < 12) return 3;
  if (d < 22) return 4;
  return 5;
}

function buildEnemyHeroTeam(user, ctx = {}) {
  const difficulty = ctx.difficulty ?? pveDifficulty(user, ctx);
  const count = enemyCountForDifficulty(difficulty, ctx);
  const squadIdx = Math.floor(difficulty / 3) % ENEMY_SQUAD_ROTATIONS.length;
  const squad = ENEMY_SQUAD_ROTATIONS[squadIdx];
  const maxTier = maxHeroTierForDifficulty(difficulty);
  const pool = HERO_TEMPLATES.filter(t => t.tier <= maxTier);
  const used = new Set();
  const templates = [];

  for (let i = 0; i < count; i++) {
    let t = HERO_TEMPLATES.find(x => x.id === squad[i % squad.length]);
    if (!t || t.tier > maxTier || used.has(t.id)) {
      const avail = pool.filter(p => !used.has(p.id));
      t = avail[(squadIdx + i + difficulty) % Math.max(1, avail.length)] || pool[i % pool.length];
    }
    if (t) { templates.push(t); used.add(t.id); }
  }

  const level = Math.max(1, Math.floor(2 + difficulty * 0.55));
  const powerMult = 1 + difficulty * 0.042;
  const bossMult = ctx.isBoss ? 1.4 : 1;
  const waveMult = ctx.waveScale || 1;

  return templates.map((template, i) => {
    const lvl = level + i;
    const statMult = (1 + (lvl - 1) * 0.055) * powerMult * bossMult * waveMult;
    const base = template.base;
    const stats = {
      str: Math.round(base.str * statMult),
      int: Math.round(base.int * statMult),
      sta: Math.round(base.sta * statMult),
      agi: Math.round(base.agi * statMult),
      acc: Math.round(base.acc * statMult),
    };
    const maxHp = Math.round((stats.sta * 40 + 600) * bossMult * waveMult);
    const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
    return {
      templateId: template.id,
      name: template.name,
      element: template.element,
      level: lvl,
      stats,
      maxHp,
      role: inferRole(stats),
      skills: (template.skills || []).map(s => ({
        ...s,
        level: s.unlockLevel <= skillLvl ? skillLvl : 0,
      })),
    };
  });
}

function battleBackgroundTheme(ctx = {}) {
  if (ctx.isPvp) return (ctx.difficulty || 0) % 2 === 0 ? 'pvp-desert' : 'pvp-castle';
  if (ctx.worldIdx === 1) return 'desert';
  if (ctx.worldIdx === 2) return 'winter';
  if (ctx.worldIdx === 0) return 'forest';
  const d = ctx.difficulty || 0;
  if (d < 10) return 'forest';
  if (d < 22) return 'ruins';
  return 'winter';
}

function enemyPreviewFromTeam(team) {
  return team.map(e => ({ name: e.name, templateId: e.templateId, level: e.level }));
}

const STAR_POOLS = { 5:[], 4:[], 3:[], 2:[] };
HERO_TEMPLATES.forEach(h => STAR_POOLS[h.tier].push(h));

const GACHA_RATES = [
  { stars:5, chance:3 }, { stars:4, chance:15 },
  { stars:3, chance:27 }, { stars:2, chance:55 },
];

function rollHero(forceMin4 = false, forceStars = null) {
  if (forceStars) {
    const pool = STAR_POOLS[forceStars];
    return pool[Math.floor(Math.random() * pool.length)];
  }
  let roll = Math.random() * 100, acc = 0, stars = 2;
  for (const t of GACHA_RATES) { acc += t.chance; if (roll <= acc) { stars = t.stars; break; } }
  if (forceMin4 && stars < 4) stars = 4;
  const pool = STAR_POOLS[stars];
  return pool[Math.floor(Math.random() * pool.length)];
}

const SKILL_NAMES  = ['Удар клинка','Боевой клич','Защитная стойка','Разрушительный шторм'];
const SKILL_UNLOCK = [1, 1, 30, 40];

// ── Роль героя, определяется автоматически по преобладающему стату ──
// (роль реально влияет на бой: кого выбирают в цель и по кому бьют)
function inferRole(base) {
  const { str, int, sta, agi, acc } = base;
  const max = Math.max(str, int, sta, agi, acc);
  if (sta === max) return 'tank';                       // танк — тянет удары на себя
  if (int === max) return 'mage';                        // маг — бьёт по самым незащищённым
  if (agi === max || acc === max) return 'archer';       // лучник — добивает слабых
  if (str === max && agi >= int) return 'cavalry';       // конница — быстрые силовики
  return 'assassin';                                     // ассасин — фокусит слабых, высокий крит
}

// вес "внимания" — насколько часто роль становится случайной целью
const THREAT_WEIGHT = { tank: 4, cavalry: 1.4, support: 1, mage: 0.8, archer: 0.8, assassin: 0.8, boss: 1, dummy: 1, melee: 1 };

// ── Контр-система ролей (по кругу): каждая роль сильна против одной и слаба против другой ──
const ROLE_COUNTER = { tank: 'cavalry', cavalry: 'archer', archer: 'assassin', assassin: 'mage', mage: 'tank' };
const ROLE_COUNTER_BONUS = 1.18; // +18% урона если роль контрит роль цели
function roleCounterMultiplier(attackerRole, defenderRole) {
  return ROLE_COUNTER[attackerRole] === defenderRole ? ROLE_COUNTER_BONUS : 1;
}

// ── Контр-система стихий (по кругу): огонь > лёд > молния > огонь. Нейтральные ни с кем не контрят. ──
const ELEMENT_COUNTER = { fire: 'ice', ice: 'lightning', lightning: 'fire' };
const ELEMENT_COUNTER_BONUS = 1.15; // +15% урона если стихия контрит стихию цели
function elementCounterMultiplier(attackerElement, defenderElement) {
  return ELEMENT_COUNTER[attackerElement] === defenderElement ? ELEMENT_COUNTER_BONUS : 1;
}

// кто выбирает цель осознанно (фокус на слабых), а не по весу
function pickTarget(attacker, enemies, focusTargetName) {
  if (!enemies.length) return null;
  // Фокус-цель, выбранная игроком перед боем — приоритет для команды A, пока цель жива
  if (focusTargetName && attacker.side === 'A') {
    const focused = enemies.find(e => e.name === focusTargetName);
    if (focused) return focused;
  }
  if (attacker.role === 'assassin' || attacker.role === 'archer') {
    // добивают того, у кого меньше всего осталось HP
    return enemies.reduce((min, e) => (e.curHp < min.curHp ? e : min), enemies[0]);
  }
  if (attacker.role === 'mage') {
    // бьют по самому незащищённому (низкая Выносливость)
    return enemies.reduce((min, e) => (e.stats.sta < min.stats.sta ? e : min), enemies[0]);
  }
  // остальные — взвешенный случайный выбор; танки тянут внимание на себя
  const weights = enemies.map(e => THREAT_WEIGHT[e.role] || 1);
  const total = weights.reduce((s, w) => s + w, 0);
  let roll = Math.random() * total;
  for (let i = 0; i < enemies.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return enemies[i];
  }
  return enemies[enemies.length - 1];
}

// ── Крит и уклонение: Точность против Ловкости ──
function resolveHit(attacker, baseDamage) {
  const acc = attacker.stats.acc || 0;
  const specs = attacker.equipSpecials || {};
  const critChance = Math.max(0.05, Math.min(0.40, acc * 0.004));
  const isCrit = Math.random() < critChance;
  const critMult = 1.8 + (specs.critDamage || 0);
  let dmg = Math.round(baseDamage * (isCrit ? critMult : 1) * (0.9 + Math.random() * 0.2));
  if (specs.finalDamage) dmg = Math.round(dmg * (1 + specs.finalDamage));
  return { damage: dmg, isCrit };
}
function checkDodge(attacker, defender) {
  const chance = Math.max(0, Math.min(0.35, (defender.stats.agi - attacker.stats.acc) * 0.004));
  return Math.random() < chance;
}

// ── Ярость: копится с каждым действием и полученным уроном.
//    При 100 ульта срабатывает ГАРАНТИРОВАННО (не по шансу) — реальное "накопил и взорвался" ──
const RAGE_PER_ACTION = 16;
const RAGE_PER_HIT_TAKEN = 12;
const RAGE_PER_CRIT_TAKEN = 20;
const RAGE_MAX = 100;

// ── Выбор действия: обычная атака или один из 4 навыков ──
function chooseAction(attacker) {
  const skills = attacker.skills || [];
  const lvl = attacker.level || 1;
  const s4 = skills.find(s => s.slot === 4);
  const s3 = skills.find(s => s.slot === 3);
  const s2 = skills.find(s => s.slot === 2);
  const s1 = skills.find(s => s.slot === 1);

  // Ультимейт — гарантированно срабатывает, как только ярость заполнена (не случайно!)
  if (s4 && lvl >= (s4.unlockLevel || 40) && (attacker.rage || 0) >= RAGE_MAX) {
    attacker.rage = 0;
    return { type: 'ultimate', skill: s4 };
  }
  if (s3 && lvl >= (s3.unlockLevel || 30) && (attacker.cds[3] || 0) === 0 && Math.random() < 0.4) {
    attacker.cds[3] = 5; return { type: 'support', skill: s3 };
  }
  if (s2 && (attacker.cds[2] || 0) === 0 && Math.random() < 0.35) {
    attacker.cds[2] = 4; return { type: 'aoe', skill: s2 };
  }
  if (s1 && (attacker.cds[1] || 0) === 0 && Math.random() < 0.3) {
    attacker.cds[1] = 3; return { type: 'power', skill: s1 };
  }
  return { type: 'attack', skill: null };
}

function tickCooldowns(fighter) {
  for (const k of [1,2,3,4]) {
    if (fighter.cds[k] > 0) fighter.cds[k] -= 1;
  }
}

// ============================================================
//  ХРАНИЛИЩЕ  (объект в памяти + автосохранение на диск)
//  Раньше все данные жили только в оперативной памяти и стирались
//  при каждом перезапуске node server.js. Теперь при старте сервер
//  подгружает game-data.json, а во время работы периодически
//  сохраняет в него users и guilds — прогресс больше не теряется.
// ============================================================
const DATA_FILE = path.join(__dirname, 'game-data.json');

const users = {};
let guildsRef = null; // заполнится ниже, после объявления guilds

const kingdomWorld = {
  nodes: {},
  marches: {},
  terrain: {},
  garrisons: [],
  nextMarchId: 1,
  version: 0,
};

function loadDataFromDisk() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      console.log('💾  game-data.json не найден — начинаем с чистого состояния');
      return;
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed.users) Object.assign(users, parsed.users);
    if (parsed.guilds && guildsRef) Object.assign(guildsRef, parsed.guilds);
    // kingdom — отключено, данные карты не загружаем

    // ── миграция: доливаем новые поля игрокам, созданным до этого обновления ──
    Object.values(users).forEach(u => {
      if (u.castleLevel === undefined)    u.castleLevel = 1;
      if (!u.research)                    u.research = {};
      if (!u.territory)                   u.territory = {};
      if (!u.territorySlots)              u.territorySlots = { gold: 2, wood: 2, stone: 2 };
      if (!u.heroShards)                  u.heroShards = {};
      if (u.lifetimeCrystalsPurchased === undefined) u.lifetimeCrystalsPurchased = 0;
      if (u.towerFloor === undefined) u.towerFloor = 0;
      if (u.constructionQueue === undefined) u.constructionQueue = null;
      if (u.researchQueue === undefined) u.researchQueue = null;
      if (u.heroDust === undefined) u.heroDust = 0;
      if (!u.amulets) u.amulets = {};
      if (!u.backpack) u.backpack = {};
      if (u.backpackSlots === undefined) u.backpackSlots = 40;
      if (u.arenaEnergy === undefined) { u.arenaEnergy = 12; u.arenaEnergyUpdatedAt = Date.now(); }
      if (u.resources.iron === undefined) u.resources.iron = 0;
      if (u.resources.summonCards === undefined) u.resources.summonCards = 0;
      if (u.summonPity === undefined) u.summonPity = 0;
      delete u.kingdomCity;
      normalizeEquipment(u);

      // Чистим "призрачные" записи героев со старых сохранений:
      // 1) дубли одного и того же героя (до появления защиты от дублирования)
      // 2) героев с templateId, которого больше нет в актуальном каталоге (старые версии игры)
      const validIds = new Set(HERO_TEMPLATES.map(t => t.id));
      const seen = {};
      const cleaned = [];
      u.heroes.forEach(h => {
        if (!validIds.has(h.templateId)) {
          // герой из давно удалённой/переименованной версии каталога — не может нормально отображаться, убираем
          return;
        }
        if (!seen[h.templateId]) {
          seen[h.templateId] = h;
          cleaned.push(h);
        } else {
          const kept = seen[h.templateId];
          if (h.stars > kept.stars || (h.stars === kept.stars && h.level > kept.level)) {
            // новая запись лучше — меняем местами, старую отправляем в рюкзак как карту
            const idx = cleaned.indexOf(kept);
            cleaned[idx] = h;
            seen[h.templateId] = h;
          }
          u.backpack = u.backpack || {};
          u.backpack[h.templateId] = (u.backpack[h.templateId] || 0) + 1;
        }
      });
      if (cleaned.length !== u.heroes.length) {
        console.log(`🧹 Игрок ${u.id}: убрано ${u.heroes.length - cleaned.length} "призрачных"/дублирующихся записей героев`);
        u.heroes = cleaned;
      }
    });

    console.log(`💾  Прогресс загружен: ${Object.keys(users).length} игрок(ов)`);
  } catch (e) {
    console.error('⚠️  Не удалось загрузить game-data.json:', e.message);
  }
}

function saveDataToDisk() {
  try {
    const payload = JSON.stringify({ users, guilds: guildsRef || {} });
    fs.writeFileSync(DATA_FILE, payload, 'utf8');
  } catch (e) {
    console.error('⚠️  Не удалось сохранить game-data.json:', e.message);
  }
}

function newBuildings() {
  const b = {};
  Object.keys(BUILDINGS_META).forEach(k => { b[k] = { level: 1 }; });
  return b;
}

// ============================================================
//  VIP-УРОВНИ — постоянный бонус за общую сумму приобретённых алмазов
//  (задел под реальный донат: как только подключится оплата,
//   каждая покупка алмазов будет увеличивать lifetimeCrystalsPurchased)
// ============================================================
// ============================================================
//  АМУЛЕТЫ — раздел экипировки (Кузница). Не дают статы, дают боевые
//  способности, которые растут по уровню (1-10) и открывают бонус на максимуме.
// ============================================================
const AMULETS = [
  {
    id: 'seal_piercing', name: 'Печать Пробития', icon: '🔺',
    slots: 2,
    unlockLordLevel: 14,
    maxLevel: 10,
    price: 250, priceGrowth: 1.35, costRes: 'gold',
    effectPerLevel: 0.01, // +1% крита по защите отряда противника за уровень
    desc: (lvl) => `Во время боя даёт +${lvl*1}% крит. удара по отряду противника`,
    bonusAtMax: '🎁 Ур.10: +15% крит. удара по отряду противника вместо обычного бонуса',
  },
  {
    id: 'seal_thorns', name: 'Печать Шипов', icon: '🌵',
    slots: 2,
    unlockLordLevel: 10,
    maxLevel: 10,
    price: 200, priceGrowth: 1.35, costRes: 'gold',
    effectPerLevel: 0.008, // +0.8% возврата урона атакующему за уровень
    desc: (lvl) => `Возвращает атакующему ${(lvl*0.8).toFixed(1)}% полученного урона`,
    bonusAtMax: '🎁 Ур.10: возврат урона срабатывает даже при уклонении',
  },
  {
    id: 'seal_vampire', name: 'Печать Вампира', icon: '🩸',
    slots: 1,
    unlockLordLevel: 6,
    maxLevel: 10,
    price: 150, priceGrowth: 1.35, costRes: 'gold',
    effectPerLevel: 0.006, // +0.6% лайфстила от нанесённого урона за уровень
    desc: (lvl) => `Отряд лечится на ${(lvl*0.6).toFixed(1)}% от нанесённого урона`,
    bonusAtMax: '🎁 Ур.10: лечение срабатывает и от урона по площади',
  },
  {
    id: 'seal_endurance', name: 'Печать Стойкости', icon: '🛡️',
    slots: 1,
    unlockLordLevel: 4,
    maxLevel: 10,
    price: 120, priceGrowth: 1.35, costRes: 'gold',
    effectPerLevel: 0.01, // -1% получаемого урона за уровень
    desc: (lvl) => `Снижает получаемый урон на ${lvl*1}%`,
    bonusAtMax: '🎁 Ур.10: первый смертельный удар в бою оставляет 1 HP (раз за бой)',
  },
];
const AMULET_MAX_SLOTS = 6; // общий пул мест под все надетые амулеты сразу

function amuletUpgradeCost(amulet, currentLevel) {
  return Math.round(amulet.price * Math.pow(amulet.priceGrowth, currentLevel));
}
function getAmuletEffect(user, amuletId) {
  const lvl = (user.amulets && user.amulets[amuletId]) || 0;
  const amulet = AMULETS.find(a => a.id === amuletId);
  return amulet ? lvl * amulet.effectPerLevel : 0;
}
function usedAmuletSlots(user) {
  if (!user.amulets) return 0;
  return Object.entries(user.amulets).reduce((sum, [id, lvl]) => {
    if (lvl <= 0) return sum;
    const a = AMULETS.find(x => x.id === id);
    return sum + (a ? a.slots : 0);
  }, 0);
}

const VIP_LEVELS = [
  { level:0, need:0,    bonusIncome:0,    bonusCombat:0,    shopDiscount:0    },
  { level:1, need:100,  bonusIncome:0.03, bonusCombat:0.02, shopDiscount:0.03 },
  { level:2, need:300,  bonusIncome:0.06, bonusCombat:0.04, shopDiscount:0.05 },
  { level:3, need:700,  bonusIncome:0.10, bonusCombat:0.07, shopDiscount:0.08 },
  { level:4, need:1500, bonusIncome:0.15, bonusCombat:0.10, shopDiscount:0.12 },
  { level:5, need:3000, bonusIncome:0.20, bonusCombat:0.15, shopDiscount:0.15 },
];
function getVipTier(user) {
  const spent = user.lifetimeCrystalsPurchased || 0;
  let tier = VIP_LEVELS[0];
  for (const t of VIP_LEVELS) { if (spent >= t.need) tier = t; }
  return tier;
}
function getVipProgress(user) {
  const spent = user.lifetimeCrystalsPurchased || 0;
  const tier = getVipTier(user);
  const nextTier = VIP_LEVELS.find(t => t.level === tier.level + 1);
  return { ...tier, spent, next: nextTier || null };
}

function calcIncome(buildings, user = null) {
  const researchBonus = user ? getResearchEffect(user, 'production') : 0;
  const vipBonus = user ? getVipTier(user).bonusIncome : 0;
  const bonus = 1 + researchBonus + vipBonus;
  return {
    gold:     (2 + buildings.kazarma.level * 0.5 + buildings.akademiya.level * 0.3) * bonus,
    wood:     (1.5 + buildings.kuznitsa.level * 0.4) * bonus,
    stone:    (1 + buildings.sokrovischnitsa.level * 0.3) * bonus,
    crystals: 0, // алмазы не фармятся пассивно — только донат, награды PvE-боссов, ежедневки, сундуки
  };
}

function applyPassiveIncome(user) {
  const now = Date.now();
  const sec = (now - user.lastUpdate) / 1000;
  if (sec <= 0) return;
  const income = calcIncome(user.buildings, user);
  const goldCap = 1000 + user.buildings.sokrovischnitsa.level * 500;
  user.resources.gold     = Math.min(goldCap, user.resources.gold + income.gold * sec);
  user.resources.wood    += income.wood    * sec;
  user.resources.stone   += income.stone   * sec;
  user.resources.crystals+= income.crystals* sec;
  user.lastUpdate = now;
}

function statsAtLevel(hero) {
  const mult = (1 + (hero.level-1)*0.06) * (1 + (hero.stars-1)*0.12);
  const b = hero.base;
  const exp = hero.expertise || { str:0, int:0, sta:0, agi:0, acc:0 };
  return {
    str:Math.round(b.str*mult*(1+exp.str*0.03)), int:Math.round(b.int*mult*(1+exp.int*0.03)),
    sta:Math.round(b.sta*mult*(1+exp.sta*0.03)), agi:Math.round(b.agi*mult*(1+exp.agi*0.03)),
    acc:Math.round(b.acc*mult*(1+exp.acc*0.03)),
  };
}

// Очков экспертизы — 1 за каждые 5 уровней героя (макс 10 на 50 уровне)
function expertisePointsEarned(level) { return Math.floor(level / 5); }
function expertisePointsSpent(expertise) {
  if (!expertise) return 0;
  return Object.values(expertise).reduce((s,v) => s+v, 0);
}

function heroMaxHp(hero, kazarmaLvl) {
  const s = statsAtLevel(hero);
  return Math.round((s.sta * 40 + 600) * (1 + kazarmaLvl * 0.05));
}

function ensureUser(userId, profile = {}, refBy = null) {
  if (users[userId]) return users[userId];
  users[userId] = {
    id: userId,
    firstName: profile.first_name || 'Герой',
    resources: { gold:500, wood:300, stone:200, crystals:50, summonCards:0 },
    buildings: newBuildings(),
    heroes: [],
    lastUpdate: Date.now(),
    firstLogin: true,
    guildId: null,
    // ── новая статистика ──
    wins: 0,
    losses: 0,
    referredBy: null,
    referralCount: 0,
    loginStreak: 0,
    lastLoginDay: null,      // строка 'YYYY-MM-DD'
    dailyClaimedToday: false,
    lastSpinAt: 0,
    claimedRankTiers: [],    // список уже полученных сундуков за ранг мощи
    // ── уровень замка (шлюз для остального) ──
    castleLevel: 1,
    // ── исследовательский институт: { nodeId: tier } ──
    research: {},
    // ── территория: { slotKey: { claimed, claimedAt } } ──
    territory: {},
    // ── сколько участков каждого ресурса открыто (расширение территории) ──
    territorySlots: { gold: 2, wood: 2, stone: 2 },
    // ── осколки героев для бесплатного открытия ──
    heroShards: {}, // { templateId: count }
    // ── VIP: сколько алмазов всего приобретено (задел под реальный донат) ──
    lifetimeCrystalsPurchased: 0,
    // ── Башня: максимальный пройденный этаж ──
    towerFloor: 0,
    pveTier: 0,
    // ── Таймеры прокачки: одна стройка (здания+замок) и одно исследование одновременно ──
    constructionQueue: null, // { type:'building'|'castle', key, targetLevel, finishAt }
    researchQueue: null,     // { nodeId, targetTier, finishAt }
    heroDust: 0,
    // ── Реликвии ──
    amulets: {}, // { amuletId: level }
    // ── Рюкзак: дубликаты героев (не сливаются автоматически) ──
    backpack: {},      // { templateId: count }
    backpackSlots: 40,
    // ── Лимит боёв на арене ──
    arenaEnergy: 12,
    arenaEnergyUpdatedAt: Date.now(),
    summonPity: 0,
  };
  // засчитываем реферала (только у нового игрока, только один раз)
  if (refBy && users[refBy] && refBy !== userId) {
    users[userId].referredBy = refBy;
    users[refBy].referralCount = (users[refBy].referralCount || 0) + 1;
    users[refBy].resources.crystals += 50; // награда пригласившему
    users[refBy].resources.gold     += 300;
  }
  return users[userId];
}

// ── Дневной вход: строка сегодняшней даты по UTC ──
function todayStr() {
  return new Date().toISOString().slice(0, 10); // 'YYYY-MM-DD'
}

// Обновляет стрик входа при каждом /api/init. Не даёт награду сама — только считает дни.
function touchDailyLogin(user) {
  const today = todayStr();
  if (user.lastLoginDay === today) return; // уже заходил сегодня
  const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (user.lastLoginDay === y) {
    user.loginStreak = (user.loginStreak % 7) + 1; // продолжаем стрик, цикл 7 дней
  } else {
    user.loginStreak = 1; // пропустил день — начинаем заново
  }
  user.lastLoginDay = today;
  user.dailyClaimedToday = false;
}

const DAILY_REWARDS = [
  { day:1, gold:100,  wood:0,   stone:0,   crystals:0  },
  { day:2, gold:150,  wood:100, stone:0,   crystals:0  },
  { day:3, gold:200,  wood:0,   stone:100, crystals:5  },
  { day:4, gold:250,  wood:150, stone:100, crystals:0  },
  { day:5, gold:300,  wood:0,   stone:0,   crystals:10 },
  { day:6, gold:400,  wood:200, stone:150, crystals:10 },
  { day:7, gold:600,  wood:300, stone:250, crystals:40 }, // финал недели — жирная награда
];

// ── Общая мощь игрока (герои) — используется в рейтинге и тирах наград ──
function heroPower(user) {
  return user.heroes.reduce((sum, h) => {
    const s = statsAtLevel(h);
    return sum + s.str + s.int + s.sta + s.agi + s.acc;
  }, 0);
}

// ── Тиры наград за мощь (сундуки) ──
const RANK_TIERS = [
  { id:'t1', minPower:200,   name:'Бронзовый сундук',  icon:'🥉', gold:200,  crystals:10 },
  { id:'t2', minPower:600,   name:'Серебряный сундук', icon:'🥈', gold:500,  crystals:25 },
  { id:'t3', minPower:1500,  name:'Золотой сундук',    icon:'🥇', gold:1200, crystals:60 },
  { id:'t4', minPower:3500,  name:'Сундук Героя',      icon:'🏆', gold:2500, crystals:120 },
  { id:'t5', minPower:7000,  name:'Сундук Легенды',    icon:'👑', gold:5000, crystals:250 },
];

// ============================================================
//  ИССЛЕДОВАТЕЛЬСКИЙ ИНСТИТУТ — постоянные % бонусы, несколько тиров
// ============================================================
const RESEARCH_NODES = [
  // ── Экономика ──
  { id:'production',  icon:'🌾', name:'Производство',       desc:'Доход всех ресурсов',       category:'economy', maxTier:5, baseCost:220, costRes:'gold',  effectPerTier:0.06 },
  { id:'fortune',      icon:'💎', name:'Удача',              desc:'Больше алмазов из наград',   category:'economy', maxTier:5, baseCost:270, costRes:'stone', effectPerTier:0.05 },
  { id:'excavation',   icon:'⛏️', name:'Раскопки',           desc:'Доход с территории',         category:'economy', maxTier:5, baseCost:240, costRes:'stone', effectPerTier:0.07 },
  // ── Военное дело ──
  { id:'combat_power', icon:'⚔️', name:'Боевая мощь',        desc:'Урон в бою',                 category:'military', maxTier:5, baseCost:260, costRes:'gold',  effectPerTier:0.04 },
  { id:'defense',      icon:'🛡️', name:'Защита',             desc:'Больше HP отряда',           category:'military', maxTier:5, baseCost:250, costRes:'gold',  effectPerTier:0.05 },
  { id:'precision',    icon:'🎯', name:'Точность',           desc:'Шанс критического удара',    category:'military', maxTier:5, baseCost:250, costRes:'wood',  effectPerTier:0.05 },
  { id:'evasion',      icon:'💨', name:'Уклонение',          desc:'Шанс избежать удара',        category:'military', maxTier:5, baseCost:250, costRes:'wood',  effectPerTier:0.05 },
  // ── Развитие ──
  { id:'construction', icon:'🔨', name:'Строительство',      desc:'Скидка на прокачку зданий',  category:'growth', maxTier:5, baseCost:230, costRes:'wood',  effectPerTier:0.05 },
  { id:'training',     icon:'🎓', name:'Подготовка героев',  desc:'Скидка на прокачку героев',  category:'growth', maxTier:5, baseCost:230, costRes:'wood',  effectPerTier:0.05 },
  { id:'expedition',   icon:'🚩', name:'Экспедиции',         desc:'Награда за поход героев',    category:'growth', maxTier:5, baseCost:210, costRes:'stone', effectPerTier:0.08 },
];
const RESEARCH_CATEGORIES = [
  { id:'economy',  name:'Экономика',     icon:'🌾' },
  { id:'military', name:'Военное дело',  icon:'⚔️' },
  { id:'growth',   name:'Развитие',      icon:'📈' },
];
const RESEARCH_UNLOCK_CASTLE_LVL = 2; // институт открывается с 2 уровня Замка

function researchCost(node, currentTier) {
  return Math.round(node.baseCost * Math.pow(1.55, currentTier));
}
function getResearchEffect(user, nodeId) {
  const tier = (user.research && user.research[nodeId]) || 0;
  const node = RESEARCH_NODES.find(n => n.id === nodeId);
  return node ? tier * node.effectPerTier : 0;
}

function publicState(user) {
  applyPassiveIncome(user);
  autoClaimConstruction(user);
  autoClaimResearch(user);
  return {
    id:        user.id,
    firstName: user.firstName,
    resources: {
      gold:     Math.floor(user.resources.gold),
      wood:     Math.floor(user.resources.wood),
      stone:    Math.floor(user.resources.stone),
      iron:     Math.floor(user.resources.iron || 0),
      crystals: Math.floor(user.resources.crystals),
      summonCards: Math.floor(user.resources.summonCards || 0),
    },
    income:    calcIncome(user.buildings, user),
    buildings: user.buildings,
    heroes:    user.heroes.map(h => ({
      ...h,
      stats: statsAtLevel(h),
      maxHp: heroMaxHp(h, user.buildings.kazarma.level),
    })),
    firstLogin: user.firstLogin,
    guildId: user.guildId || null,
    // ── новое ──
    wins: user.wins || 0,
    losses: user.losses || 0,
    power: heroPower(user),
    referralCount: user.referralCount || 0,
    loginStreak: user.loginStreak || 0,
    dailyClaimedToday: !!user.dailyClaimedToday,
    claimedRankTiers: user.claimedRankTiers || [],
    lastSpinAt: user.lastSpinAt || 0,
    // ── замок / институт / территория / осколки ──
    castleLevel: user.castleLevel || 1,
    research: user.research || {},
    territory: user.territory || {},
    territorySlots: user.territorySlots || { gold:2, wood:2, stone:2 },
    heroShards: user.heroShards || {},
    expeditionBonus: getResearchEffect(user, 'expedition'), // отдаём фронту, экспедиция считается там
    vip: getVipProgress(user),
    towerFloor: user.towerFloor || 0,
    pveTier: user.pveTier || 0,
    heroDust: Math.floor(user.heroDust || 0),
    amulets: user.amulets || {},
    amuletSlotsUsed: usedAmuletSlots(user),
    amuletSlotsMax: AMULET_MAX_SLOTS,
    backpack: user.backpack || {},
    backpackSlots: user.backpackSlots || 40,
    arenaEnergy: getArenaEnergy(user),
    arenaEnergyMax: ARENA_ENERGY_MAX,
    msUntilNextArenaEnergy: msUntilNextArenaEnergy(user),
    constructionQueue: user.constructionQueue || null,
    researchQueue: user.researchQueue || null,
    summonPity: user.summonPity || 0,
    equipped: user.equipped || {},
    equipmentInventory: user.equipmentInventory || [],
    equipmentBonus: calcEquipStatBonus(getEquippedItems(user)),
    equipmentSpecials: aggregateEquipSpecials(getEquippedItems(user)),
  };
}

function addHeroToUser(user, template) {
  const existing = user.heroes.find(h => h.templateId === template.id);
  if (existing) {
    // Дубликат идёт в рюкзак — игрок сам решает, сливать ли его в звезду или разрушить на пыль (common/rare)
    user.backpack = user.backpack || {};
    const usedSlots = Object.values(user.backpack).filter(c => c > 0).length;
    const isNewSlot = !(user.backpack[template.id] > 0);

    if (isNewSlot && usedSlots >= (user.backpackSlots || 40)) {
      // Рюкзак полон и это новый тип карты — конвертируем в небольшую пыль, чтобы не терять награду совсем
      const fallbackDust = 15;
      user.heroDust = (user.heroDust || 0) + fallbackDust;
      return { ...existing, stats: statsAtLevel(existing), isDuplicate: true, wentToBackpack: false, backpackFull: true, dustGained: fallbackDust };
    }

    user.backpack[template.id] = (user.backpack[template.id] || 0) + 1;
    return { ...existing, stats: statsAtLevel(existing), isDuplicate: true, wentToBackpack: true, dustGained: 0 };
  }
  const hero = {
    uid:        template.id + '_' + Math.random().toString(36).slice(2, 9),
    templateId: template.id,
    name:       template.name,
    maxStars:   template.maxStars,
    stars:      1,
    level:      1,
    hp:         1000,
    healAt:     0,
    image:      `/images/heroes/${template.id}.png`,
    base:       template.base,
    element:    template.element || 'neutral',
    skills:     (template.skills || SKILL_NAMES.map((n,i) => ({ name:n, slot:i+1, unlockLevel:SKILL_UNLOCK[i] })))
                  .map(s => ({ ...s, level: 0 })),
    expertise:  { str:0, int:0, sta:0, agi:0, acc:0 },
  };
  user.heroes.push(hero);
  return { ...hero, stats: statsAtLevel(hero), isDuplicate: false, dustGained: 0 };
}

// Сколько карт-дублей нужно слить, чтобы поднять героя с текущей звезды на следующую (растёт: 2,3,4,5,6...)
function fusionCardsNeeded(currentStars) {
  return currentStars + 1;
}

// Цена звезды растёт с текущим числом звёзд и редкостью героя (легендарки дороже)
function starUpCost(hero) {
  const rarityMult = hero.maxStars >= 5 ? 3 : hero.maxStars >= 4 ? 2 : 1;
  return 50 * hero.stars * rarityMult;
}

// ============================================================
//  РОУТЫ
// ============================================================

app.post('/api/init', (req, res) => {
  const { userId, profile, ref } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId required' });

  const isNewUser = !users[userId];
  const user = ensureUser(userId, profile, ref);

  // ── Офлайн-доход: сколько ресурсов накопилось, пока игрока не было ──
  const beforeGold = user.resources.gold, beforeWood = user.resources.wood;
  const beforeStone = user.resources.stone, beforeCrystals = user.resources.crystals;
  const elapsedMs = Date.now() - user.lastUpdate;
  applyPassiveIncome(user);
  const offlineGain = {
    gold:     Math.floor(user.resources.gold     - beforeGold),
    wood:     Math.floor(user.resources.wood     - beforeWood),
    stone:    Math.floor(user.resources.stone    - beforeStone),
    crystals: Math.floor(user.resources.crystals - beforeCrystals),
  };
  // Показываем попап офлайн-дохода только если отсутствовал больше 2 минут и это не первый вход
  const showOfflinePopup = !isNewUser && elapsedMs > 2 * 60 * 1000 &&
    (offlineGain.gold > 0 || offlineGain.wood > 0 || offlineGain.stone > 0 || offlineGain.crystals > 0);

  // ── Дневной вход ──
  touchDailyLogin(user);

  let starterPulls = null;
  if (user.firstLogin && user.heroes.length === 0) {
    // Гарантированный приветственный набор: 1 эпический + 1 редкий + 1 обычный (не случайно, как в обычной гаче)
    starterPulls = [
      addHeroToUser(user, rollHero(false, 4)), // эпический
      addHeroToUser(user, rollHero(false, 3)), // редкий
      addHeroToUser(user, rollHero(false, 2)), // обычный
    ];
    user.firstLogin = false;
  }

  res.json({
    user: publicState(user),
    starterPulls,
    offline: showOfflinePopup ? { ...offlineGain, awaySeconds: Math.round(elapsedMs/1000) } : null,
    equipmentCatalog: CRAFT_RECIPES.map(enrichRecipe),
  });
});

app.get('/api/user/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ user: publicState(user) });
});

app.post('/api/building/upgrade', (req, res) => {
  const { userId, building } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!BUILDINGS_META[building]) return res.status(400).json({ error: 'unknown building' });

  applyPassiveIncome(user);
  autoClaimConstruction(user);
  if (user.constructionQueue) return res.status(400).json({ error: 'Стройка уже идёт', queue: user.constructionQueue });

  const lvl = user.buildings[building].level;
  if (lvl >= MAX_BUILDING_LEVEL) return res.status(400).json({ error: 'max level' });

  // ── Замок-шлюз: здание не может обогнать уровень Замка более чем на фиксированный запас ──
  const castleCap = (user.castleLevel || 1) * 4;
  if (lvl >= castleCap) {
    return res.status(400).json({ error: `Нужен Замок ${Math.ceil((lvl+1)/4)} уровня`, needCastleLevel: Math.ceil((lvl+1)/4) });
  }

  const discount = getResearchEffect(user, 'construction');
  const cost   = Math.round(upgradeCost(building, lvl) * (1 - discount));
  const resKey = BUILDINGS_META[building].resource;
  if (user.resources[resKey] < cost) return res.status(400).json({ error: 'not enough resources' });

  user.resources[resKey] -= cost;
  const duration = Math.round(buildingUpgradeDuration(lvl) * (1 - discount));
  user.constructionQueue = { type:'building', key:building, targetLevel: lvl+1, finishAt: Date.now() + duration*1000 };
  res.json({ user: publicState(user) });
});

app.post('/api/building/claim', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const claimed = autoClaimConstruction(user);
  if (!claimed) return res.status(400).json({ error: 'not ready' });
  res.json({ claimed, user: publicState(user) });
});

app.post('/api/building/speedup', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  autoClaimConstruction(user);
  const q = user.constructionQueue;
  if (!q) return res.status(400).json({ error: 'nothing to speed up' });

  const secondsLeft = Math.max(0, Math.round((q.finishAt - Date.now())/1000));
  const cost = speedupCost(secondsLeft);
  if (user.resources.crystals < cost) return res.status(400).json({ error: 'not enough crystals' });

  user.resources.crystals -= cost;
  q.finishAt = Date.now();
  const claimed = autoClaimConstruction(user);
  res.json({ cost, claimed, user: publicState(user) });
});

const SUMMON_PITY_MAX = 30;
const SUMMON_COST = { single: { cards: 1, crystals: 100 }, multi: { cards: 10, crystals: 900 } };

app.post('/api/summon', (req, res) => {
  const { userId, count } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  const n = count === 10 ? 10 : 1;
  const costs = n === 10 ? SUMMON_COST.multi : SUMMON_COST.single;
  const cards = user.resources.summonCards || 0;
  let paidWith = null;

  if (cards >= costs.cards) {
    user.resources.summonCards -= costs.cards;
    paidWith = 'card';
  } else if (user.resources.crystals >= costs.crystals) {
    user.resources.crystals -= costs.crystals;
    paidWith = 'crystals';
  } else if (cards > 0) {
    return res.status(400).json({ error: `Нужно ${costs.cards} карт призыва или ${costs.crystals} алмазов` });
  } else {
    return res.status(400).json({ error: `Нужно ${costs.crystals} алмазов` });
  }

  const pulls = [];
  for (let i = 0; i < n; i += 1) {
    user.summonPity = (user.summonPity || 0) + 1;
    const forceLegendary = user.summonPity >= SUMMON_PITY_MAX;
    const template = rollHero(false, forceLegendary ? 5 : null);
    if (template.tier === 5) user.summonPity = 0;
    pulls.push(addHeroToUser(user, template));
  }

  res.json({ user: publicState(user), pulls, paidWith, summonPity: user.summonPity || 0 });
});

app.get('/api/equipment/catalog', (_req, res) => {
  res.json({ recipes: CRAFT_RECIPES.map(enrichRecipe) });
});

app.post('/api/equipment/craft', (req, res) => {
  const { userId, recipeId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);
  normalizeEquipment(user);

  const recipe = RECIPE_BY_ID[recipeId];
  if (!recipe) return res.status(400).json({ error: 'unknown recipe' });

  const maxHeroLevel = user.heroes.reduce((m, h) => Math.max(m, h.level || 1), 0);
  if (maxHeroLevel < recipe.reqLevel) return res.status(400).json({ error: `Нужен герой ${recipe.reqLevel} уровня` });

  const discount = kuznitsaDiscount(user);
  const cost = applyCraftCost(recipe.cost, discount);
  if (!canPayCost(user, cost)) return res.status(400).json({ error: 'not enough resources' });

  payCost(user, cost);
  if (!user.equipmentInventory.includes(recipeId)) user.equipmentInventory.push(recipeId);
  saveDataToDisk();
  res.json({ user: publicState(user), item: enrichRecipe(recipe), costPaid: cost });
});

app.post('/api/equipment/equip', (req, res) => {
  const { userId, recipeId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  normalizeEquipment(user);

  const recipe = RECIPE_BY_ID[recipeId];
  if (!recipe) return res.status(400).json({ error: 'unknown recipe' });
  if (!user.equipmentInventory.includes(recipeId)) return res.status(400).json({ error: 'item not owned' });

  user.equipped[recipe.slot] = recipeId;
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

app.post('/api/equipment/unequip', (req, res) => {
  const { userId, slot } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  normalizeEquipment(user);

  if (!user.equipped[slot]) return res.status(400).json({ error: 'slot empty' });
  delete user.equipped[slot];
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

app.post('/api/hero/levelup', (req, res) => {
  const { userId, heroUid } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  const hero = user.heroes.find(h => h.uid === heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });
  if (hero.level >= 50) return res.status(400).json({ error: 'max level' });

  const trainingDiscount = getResearchEffect(user, 'training');
  const cost = Math.round(90 * Math.pow(1.15, hero.level) * (1 - trainingDiscount));
  if (user.resources.gold < cost) return res.status(400).json({ error: 'not enough gold' });

  user.resources.gold -= cost;
  hero.level += 1;
  res.json({ user: publicState(user) });
});

app.post('/api/hero/skill/upgrade', (req, res) => {
  const { userId, heroUid, slot } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  const hero  = user.heroes.find(h => h.uid === heroUid);
  if (!hero)  return res.status(404).json({ error: 'hero not found' });
  const skill = hero.skills.find(s => s.slot === slot);
  if (!skill) return res.status(400).json({ error: 'no such skill' });
  if (hero.level < skill.unlockLevel) return res.status(400).json({ error: 'skill locked' });

  const labLevel = user.buildings.laboratoriya?.level || 1;
  const labDiscount = Math.min(0.6, labLevel * 0.04); // -4% за уровень, максимум -60%
  const cost = Math.round(50 * Math.pow(1.28, skill.level) * (1 - labDiscount));
  if (user.resources.crystals < cost) return res.status(400).json({ error: 'not enough crystals' });

  user.resources.crystals -= cost;
  skill.level += 1;
  res.json({ user: publicState(user), costPaid: cost, labDiscountPct: Math.round(labDiscount*100) });
});

// ── Снаряжение лорда ──
function normalizeEquipment(user) {
  if (!user.equipped) user.equipped = {};
  if (!Array.isArray(user.equipmentInventory)) user.equipmentInventory = [];
}

function getEquippedItems(user) {
  normalizeEquipment(user);
  const out = {};
  Object.entries(user.equipped).forEach(([slot, id]) => {
    if (!id) return;
    const recipe = RECIPE_BY_ID[id];
    if (recipe) out[slot] = enrichRecipe(recipe);
  });
  return out;
}

function applyEquipmentToTeam(team, user) {
  const equipped = getEquippedItems(user);
  const statBonus = calcEquipStatBonus(equipped);
  const equipSpecials = aggregateEquipSpecials(equipped);
  return team.map(f => ({
    ...f,
    stats: {
      str: f.stats.str + statBonus.str,
      int: f.stats.int + statBonus.int,
      sta: f.stats.sta + statBonus.sta,
      agi: f.stats.agi + statBonus.agi,
      acc: f.stats.acc + statBonus.acc,
    },
    maxHp: f.maxHp + Math.round(statBonus.sta * 35),
    equipSpecials,
  }));
}

function kuznitsaDiscount(user) {
  const lvl = user.buildings?.kuznitsa?.level || 1;
  return Math.min(0.6, (lvl - 1) * 0.04);
}

function applyCraftCost(cost, discount) {
  const out = {};
  Object.entries(cost).forEach(([k, v]) => {
    out[k] = Math.round(v * (1 - discount));
  });
  return out;
}

function canPayCost(user, cost) {
  return Object.entries(cost).every(([k, v]) => (user.resources[k] || 0) >= v);
}

function payCost(user, cost) {
  Object.entries(cost).forEach(([k, v]) => {
    user.resources[k] = (user.resources[k] || 0) - v;
  });
}

// ── Боевая симуляция ────────────────────────────────────────
function simulateBattle(teamA, teamB, focusTargetName = null) {
  // Готовим бойцов: текущее HP, роль (по статам), кулдауны навыков, ярость
  const prep = (list, side) => list.map(h => ({
    ...h,
    curHp: h.maxHp,
    side,
    role: h.role || inferRole(h.stats),
    skills: h.skills || [],
    level: h.level || 1,
    cds: { 1:0, 2:0, 3:0, 4:0 },
    rage: 0,
  }));
  const a = prep(teamA, 'A');
  const b = prep(teamB, 'B');
  const log = [];
  let round = 1;

  const aliveA = () => a.filter(f => f.curHp > 0);
  const aliveB = () => b.filter(f => f.curHp > 0);
  const baseDamage = (f) => f.stats.str * 1.8 + f.stats.int * 0.6;

  function pushHit(attacker, target, dmgRaw, isCrit, kind, skillName) {
    if (checkDodge(attacker, target)) {
      log.push({ round, attacker: attacker.name, target: target.name, damage: 0, targetHpLeft: target.curHp, kind: 'dodge', skillName: skillName || null, attackerRage: attacker.rage, targetRage: target.rage });
      return;
    }
    const roleMult = roleCounterMultiplier(attacker.role, target.role);
    const elemMult = elementCounterMultiplier(attacker.element, target.element);
    const counterMult = roleMult * elemMult;
    let dmg = Math.max(1, Math.round(dmgRaw * counterMult));
    const absorb = target.equipSpecials?.damageAbsorb || 0;
    if (absorb > 0) dmg = Math.max(1, Math.round(dmg * (1 - Math.min(0.55, absorb))));
    target.curHp = Math.max(0, target.curHp - dmg);

    // Ярость: атакующий копит за собственное действие, цель — за полученный урон
    attacker.rage = Math.min(RAGE_MAX, (attacker.rage || 0) + RAGE_PER_ACTION);
    target.rage   = Math.min(RAGE_MAX, (target.rage || 0) + (isCrit ? RAGE_PER_CRIT_TAKEN : RAGE_PER_HIT_TAKEN));

    log.push({
      round, attacker: attacker.name, target: target.name,
      damage: dmg, targetHpLeft: target.curHp,
      kind: isCrit ? 'crit' : kind, skillName: skillName || null,
      isCounter: counterMult > 1,
      attackerRage: attacker.rage, targetRage: target.rage,
    });
  }

  function actTurn(fighter, enemies, allies) {
    if (fighter.curHp <= 0) return;
    tickCooldowns(fighter);
    const liveEnemies = enemies.filter(e => e.curHp > 0);
    if (!liveEnemies.length) return;

    const focus = fighter.side === 'A' ? focusTargetName : null;
    const action = chooseAction(fighter);
    const base = baseDamage(fighter);

    if (action.type === 'aoe') {
      // навык 2 — урон по всем живым врагам
      liveEnemies.forEach(tgt => {
        const { damage, isCrit } = resolveHit(fighter, base * 0.65);
        pushHit(fighter, tgt, damage, isCrit, 'aoe', action.skill.name);
      });
      return;
    }

    if (action.type === 'support') {
      // навык 3 — лечим союзника с наименьшим % HP (или себя)
      const liveAllies = allies.filter(f => f.curHp > 0);
      const target = liveAllies.reduce((min, f) =>
        (f.curHp / f.maxHp) < (min.curHp / min.maxHp) ? f : min, fighter);
      const heal = Math.round(target.maxHp * 0.18);
      target.curHp = Math.min(target.maxHp, target.curHp + heal);
      fighter.rage = Math.min(RAGE_MAX, (fighter.rage || 0) + RAGE_PER_ACTION);
      log.push({
        round, attacker: fighter.name, target: target.name,
        damage: -heal, targetHpLeft: target.curHp, kind: 'heal', skillName: action.skill.name,
        attackerRage: fighter.rage, targetRage: target.rage,
      });
      return;
    }

    if (action.type === 'ultimate') {
      // навык 4 — мощный удар по приоритетной цели (уважает фокус-цель игрока)
      const tgt = pickTarget(fighter, liveEnemies, focus);
      const { damage, isCrit } = resolveHit(fighter, base * 2.2);
      pushHit(fighter, tgt, damage, isCrit, 'ultimate', action.skill.name);
      return;
    }

    if (action.type === 'power') {
      // навык 1 — усиленная одиночная атака
      const tgt = pickTarget(fighter, liveEnemies, focus);
      const { damage, isCrit } = resolveHit(fighter, base * 1.4);
      pushHit(fighter, tgt, damage, isCrit, 'power', action.skill.name);
      return;
    }

    // обычная автоатака
    const tgt = pickTarget(fighter, liveEnemies, focus);
    const { damage, isCrit } = resolveHit(fighter, base);
    pushHit(fighter, tgt, damage, isCrit, 'attack', null);

    // Скорость атаки — шанс дополнительного удара
    const atkSpd = fighter.equipSpecials?.attackSpeed || 0;
    if (atkSpd > 0 && Math.random() < atkSpd && tgt.curHp > 0) {
      const live2 = enemies.filter(e => e.curHp > 0);
      if (live2.length) {
        const tgt2 = pickTarget(fighter, live2, focus);
        const extra = resolveHit(fighter, base * 0.75);
        pushHit(fighter, tgt2, extra.damage, extra.isCrit, 'attack', 'Доп. удар');
      }
    }
  }

  while (aliveA().length > 0 && aliveB().length > 0 && round <= 20) {
    // Инициатива: все живые бойцы обеих сторон бьют по одному в этом раунде,
    // порядок — по Ловкости (с небольшим случайным разбросом, чтобы не было 100% предсказуемо)
    const order = [...aliveA(), ...aliveB()]
      .map(f => ({ f, roll: f.stats.agi * (0.85 + Math.random() * 0.3) }))
      .sort((x, y) => y.roll - x.roll)
      .map(x => x.f);

    for (const fighter of order) {
      if (fighter.curHp <= 0) continue;
      if (aliveA().length === 0 || aliveB().length === 0) break;
      if (fighter.side === 'A') actTurn(fighter, b, a);
      else actTurn(fighter, a, b);
    }
    round++;
  }

  const winner = aliveA().length > aliveB().length ? 'A'
               : aliveB().length > aliveA().length ? 'B' : 'draw';
  const powerOf = (f) => f.stats.str + f.stats.int + f.stats.sta + f.stats.agi + f.stats.acc;
  return {
    winner, log,
    teamAResult: a.map(h => ({ name:h.name, templateId:h.templateId, hpLeft:h.curHp, maxHp:h.maxHp, role:h.role })),
    teamBResult: b.map(h => ({ name:h.name, templateId:h.templateId, hpLeft:h.curHp, maxHp:h.maxHp, role:h.role })),
    powerA: a.reduce((s,h) => s + powerOf(h), 0),
    powerB: b.reduce((s,h) => s + powerOf(h), 0),
  };
}

function applyBattleDmg(user, heroUids) {
  const dmgPer = Math.round(5000 / Math.max(1, heroUids.length));
  heroUids.forEach(uid => {
    const h = user.heroes.find(h => h.uid === uid);
    if (!h) return;
    h.hp = Math.max(1, (h.hp || 1000) - dmgPer);
    h.healAt = Date.now() + 5*60*1000;
  });
}

// Казарма даёт +ATK в любом бою, Арена даёт дополнительный бонус только в PvP,
// Институт добавляет Защиту (HP), Точность (крит) и Уклонение (AGI)
function applyBuildingCombatBonus(team, buildings, isPvp, researchBonus = 0, vipBonus = 0, extra = {}) {
  const kazarmaBonus = 1 + ((buildings.kazarma?.level || 1) * 0.03);
  const arenaBonus   = isPvp ? 1 + ((buildings.arena?.level || 1) * 0.04) : 1;
  const mult = kazarmaBonus * arenaBonus * (1 + researchBonus + vipBonus);
  const defMult = 1 + (extra.defense || 0);
  const accMult = 1 + (extra.precision || 0);
  const agiMult = 1 + (extra.evasion || 0);
  return team.map(f => ({
    ...f,
    stats: {
      ...f.stats,
      str: Math.round(f.stats.str * mult),
      int: Math.round(f.stats.int * mult),
      acc: Math.round(f.stats.acc * accMult),
      agi: Math.round(f.stats.agi * agiMult),
    },
    maxHp: f.maxHp ? Math.round(f.maxHp * defMult) : f.maxHp,
  }));
}

// ── Синергия отряда: 2+ героя одной стихии ИЛИ одной роли в команде дают бонус +8% (за каждый тип, суммируется) ──
function applySquadSynergy(team) {
  if (!team || team.length < 2) return team;
  const elemCounts = {};
  const roleCounts = {};
  team.forEach(h => {
    const el = h.element || 'neutral';
    if (el !== 'neutral') elemCounts[el] = (elemCounts[el] || 0) + 1;
    const role = h.role || inferRole(h.stats);
    roleCounts[role] = (roleCounts[role] || 0) + 1;
  });
  const hasElemSynergy = Object.values(elemCounts).some(c => c >= 2);
  const hasRoleSynergy = Object.values(roleCounts).some(c => c >= 2);
  if (!hasElemSynergy && !hasRoleSynergy) return team;

  const mult = 1 + (hasElemSynergy ? 0.08 : 0) + (hasRoleSynergy ? 0.08 : 0);
  return team.map(f => ({
    ...f,
    stats: { ...f.stats, str: Math.round(f.stats.str * mult), int: Math.round(f.stats.int * mult) },
    synergyBonus: Math.round((mult - 1) * 100), // отдаём фронту для честного отображения
  }));
}

app.post('/api/battle/pve-preview', (req, res) => {
  const { userId, worldIdx, stageIdx, floor, waveNum } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const ctx = {
    worldIdx, stageIdx, floor, waveNum,
    isBoss: stageIdx === 9 || (floor != null && floor % 10 === 0),
  };
  const difficulty = pveDifficulty(user, ctx);
  const enemies = buildEnemyHeroTeam(user, { ...ctx, difficulty });
  res.json({
    difficulty,
    enemies: enemyPreviewFromTeam(enemies),
    backgroundTheme: battleBackgroundTheme({ ...ctx, difficulty }),
  });
});

app.post('/api/battle/pve', (req, res) => {
  const { userId, heroUids, focusTargetName, worldIdx, stageIdx } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  let team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats:statsAtLevel(h), maxHp:heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  team = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  team = applyEquipmentToTeam(team, user);
  team = applySquadSynergy(team);

  const ctx = { worldIdx, stageIdx, isBoss: stageIdx === 9 };
  const difficulty = pveDifficulty(user, ctx);
  const enemies = buildEnemyHeroTeam(user, { ...ctx, difficulty });
  const avg = team.reduce((s,h) => s+h.level, 0) / team.length;

  const result  = simulateBattle(team, enemies, focusTargetName || null);
  applyBattleDmg(user, heroUids);
  if (result.winner === 'A') {
    user.wins = (user.wins||0) + 1;
    user.heroDust = (user.heroDust||0) + 2;
    if (worldIdx == null && stageIdx == null) user.pveTier = (user.pveTier || 0) + 1;
  } else user.losses = (user.losses||0) + 1;

  const isMap = worldIdx != null && stageIdx != null;
  const reward = isMap
    ? { gold: 80 + worldIdx * 80 + stageIdx * 40, wood: 20 + stageIdx * 5, crystals: result.winner === 'A' ? (stageIdx === 9 ? 30 : 5 + worldIdx * 3 + stageIdx * 2) : 2 }
    : { gold: 80 + Math.round(avg * 5), wood: 30, crystals: result.winner === 'A' ? 10 : 2 };
  user.resources.gold     += reward.gold;
  user.resources.wood     += reward.wood;
  user.resources.crystals += reward.crystals;

  const battleMeta = {
    backgroundTheme: battleBackgroundTheme({ ...ctx, difficulty }),
    difficulty,
    enemies: enemyPreviewFromTeam(enemies),
  };

  res.json({ result, reward, battleMeta, user: publicState(user) });
});

app.post('/api/battle/pvp', (req, res) => {
  const { userId, heroUids, focusTargetName } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  if (getArenaEnergy(user) <= 0) {
    return res.status(400).json({ error: 'Закончилась энергия арены', msUntilNext: msUntilNextArenaEnergy(user) });
  }
  user.arenaEnergy -= 1;

  let team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats:statsAtLevel(h), maxHp:heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  team = applyBuildingCombatBonus(team, user.buildings, true, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  team = applyEquipmentToTeam(team, user);
  team = applySquadSynergy(team);
  let enemyTeam, opponentName;

  if (opponents.length > 0) {
    const opp = opponents[Math.floor(Math.random()*opponents.length)];
    enemyTeam    = opp.heroes.slice(0,3).map(h => ({
      ...h, stats:statsAtLevel(h), maxHp:heroMaxHp(h, opp.buildings.kazarma.level),
    }));
    enemyTeam = applyBuildingCombatBonus(enemyTeam, opp.buildings, true, getResearchEffect(opp, 'combat_power'), getVipTier(opp).bonusCombat, { defense: getResearchEffect(opp,'defense'), precision: getResearchEffect(opp,'precision'), evasion: getResearchEffect(opp,'evasion') });
    enemyTeam = applyEquipmentToTeam(enemyTeam, opp);
    opponentName = opp.firstName || 'Соперник';
  } else {
    enemyTeam    = team.map((h,i) => ({
      name:`Соперник ${i+1}`,
      stats:{ str:h.stats.str*0.9, int:h.stats.int*0.9, sta:h.stats.sta, agi:h.stats.agi*0.9, acc:h.stats.acc*0.9 },
      maxHp:h.maxHp, role:'melee',
    }));
    opponentName = 'Тренировочный манекен';
  }

  const result = simulateBattle(team, enemyTeam, focusTargetName || null);
  applyBattleDmg(user, heroUids);
  if (result.winner === 'A') { user.wins = (user.wins||0) + 1; user.heroDust = (user.heroDust||0) + 2; } else user.losses = (user.losses||0) + 1;

  const reward = result.winner==='A' ? {gold:150,crystals:20} : {gold:40,crystals:5};
  user.resources.gold     += reward.gold;
  user.resources.crystals += reward.crystals;

  const battleMeta = {
    backgroundTheme: battleBackgroundTheme({ isPvp: true, difficulty: user.wins || 0 }),
    enemies: enemyPreviewFromTeam(enemyTeam),
  };

  res.json({ result, reward, opponentName, battleMeta, user: publicState(user) });
});

// ============================================================
//  ГИЛЬДИИ  +  ПОДЗЕМЕЛЬЕ (совместный рейд-босс)
// ============================================================
const guilds = {};        // guildId -> guild object
guildsRef = guilds;        // связываем с автосохранением, объявленным выше
const GUILD_MAX_MEMBERS = 20;
const GUILD_EMBLEMS = ['🛡️','⚔️','🐉','🦅','🔥','⚡','💀','👑','🌙','🗡️'];

const RAID_BOSSES = [
  { name: 'Страж Подземелья',  icon: '👹' },
  { name: 'Пожиратель Душ',    icon: '💀' },
  { name: 'Древний Голем',     icon: '🗿' },
  { name: 'Владыка Тьмы',      icon: '😈' },
  { name: 'Костяной Дракон',   icon: '🐲' },
];

function newRaidBoss(level) {
  const tpl = RAID_BOSSES[(level - 1) % RAID_BOSSES.length];
  const maxHp = Math.round(80000 * Math.pow(1.35, level - 1));
  return {
    level,
    name: tpl.name,
    icon: tpl.icon,
    maxHp,
    hp: maxHp,
    damageLog: {},   // userId -> total damage dealt this cycle
    defeatedCount: 0,
  };
}

function createGuild(name, icon, ownerId) {
  const id = 'g_' + Math.random().toString(36).slice(2, 9);
  guilds[id] = {
    id,
    name: (name || 'Безымянная Гильдия').slice(0, 24),
    icon: icon || GUILD_EMBLEMS[Math.floor(Math.random() * GUILD_EMBLEMS.length)],
    ownerId,
    members: [ownerId],
    createdAt: Date.now(),
    boss: newRaidBoss(1),
  };
  return guilds[id];
}

function publicGuild(guild) {
  const memberInfos = guild.members
    .map(uid => users[uid])
    .filter(Boolean)
    .map(u => ({
      id: u.id,
      firstName: u.firstName,
      power: heroPower(u),
      isOwner: u.id === guild.ownerId,
      damageDealt: guild.boss.damageLog[u.id] || 0,
    }))
    .sort((a, b) => b.power - a.power);

  const totalPower = memberInfos.reduce((s, m) => s + m.power, 0);
  const leaderboard = [...memberInfos].sort((a, b) => b.damageDealt - a.damageDealt);

  return {
    id: guild.id,
    name: guild.name,
    icon: guild.icon,
    ownerId: guild.ownerId,
    memberCount: guild.members.length,
    maxMembers: GUILD_MAX_MEMBERS,
    totalPower,
    members: memberInfos,
    leaderboard,
    boss: {
      level: guild.boss.level,
      name: guild.boss.name,
      icon: guild.boss.icon,
      hp: Math.max(0, Math.round(guild.boss.hp)),
      maxHp: guild.boss.maxHp,
      defeatedCount: guild.boss.defeatedCount,
    },
  };
}

// Список гильдий для просмотра/вступления
app.get('/api/guild/list', (req, res) => {
  const list = Object.values(guilds).map(g => ({
    id: g.id,
    name: g.name,
    icon: g.icon,
    memberCount: g.members.length,
    maxMembers: GUILD_MAX_MEMBERS,
    bossLevel: g.boss.level,
  })).sort((a, b) => b.memberCount - a.memberCount);
  res.json({ guilds: list });
});

// Инфо о своей гильдии
app.get('/api/guild/mine/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!user.guildId || !guilds[user.guildId]) return res.json({ guild: null });
  res.json({ guild: publicGuild(guilds[user.guildId]) });
});

// Создать гильдию
app.post('/api/guild/create', (req, res) => {
  const { userId, name, icon } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (user.guildId) return res.status(400).json({ error: 'already in guild' });
  if (!name || !name.trim()) return res.status(400).json({ error: 'name required' });

  const guild = createGuild(name.trim(), icon, userId);
  user.guildId = guild.id;
  res.json({ guild: publicGuild(guild) });
});

// Вступить в гильдию
app.post('/api/guild/join', (req, res) => {
  const { userId, guildId } = req.body;
  const user = users[userId];
  const guild = guilds[guildId];
  if (!user)  return res.status(404).json({ error: 'user not found' });
  if (!guild) return res.status(404).json({ error: 'guild not found' });
  if (user.guildId) return res.status(400).json({ error: 'already in guild' });
  if (guild.members.length >= GUILD_MAX_MEMBERS) return res.status(400).json({ error: 'guild full' });

  guild.members.push(userId);
  user.guildId = guild.id;
  res.json({ guild: publicGuild(guild) });
});

// Покинуть гильдию
app.post('/api/guild/leave', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const guild = guilds[user.guildId];
  if (!guild) return res.status(400).json({ error: 'not in a guild' });

  guild.members = guild.members.filter(id => id !== userId);
  user.guildId = null;

  // передаём владение следующему участнику, если владелец ушёл
  if (guild.ownerId === userId && guild.members.length > 0) {
    guild.ownerId = guild.members[0];
  }
  // если гильдия опустела — удаляем
  if (guild.members.length === 0) {
    delete guilds[guild.id];
  }

  res.json({ ok: true });
});

// Атаковать гильд-босса подземелья
app.post('/api/guild/boss/attack', (req, res) => {
  const { userId, heroUids } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const guild = guilds[user.guildId];
  if (!guild) return res.status(400).json({ error: 'not in a guild' });

  applyPassiveIncome(user);

  const team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  const buffedTeam = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  const buffedTeamSyn = applySquadSynergy(applyEquipmentToTeam(buffedTeam, user));

  const boss = guild.boss;
  const bossTeam = [{
    name: boss.name,
    stats: { str: 40 + boss.level * 22, int: 20 + boss.level * 14, sta: 60 + boss.level * 30, agi: 15 + boss.level * 8, acc: 15 + boss.level * 8 },
    maxHp: boss.hp, // текущее HP босса — общий пул на всю гильдию
    role: 'boss',
    level: 99,
    skills: [
      { slot:1, name:'Сокрушающий Удар', icon:'💥', unlockLevel:1 },
      { slot:2, name:'Волна Тьмы',       icon:'🌑', unlockLevel:1 },
    ],
  }];

  const result = simulateBattle(buffedTeamSyn, bossTeam);
  applyBattleDmg(user, heroUids);

  // Считаем реальный урон, нанесённый боссу в этом бою (по логу — все удары от игрока по цели-боссу)
  const dmgDealt = result.log
    .filter(e => e.target === boss.name)
    .reduce((s, e) => s + e.damage, 0);

  const actualDmg = Math.min(dmgDealt, boss.hp);
  boss.hp = Math.max(0, boss.hp - dmgDealt);
  boss.damageLog[userId] = (boss.damageLog[userId] || 0) + actualDmg;

  let defeated = false;
  let rewardAll = null;

  if (boss.hp <= 0) {
    defeated = true;
    boss.defeatedCount += 1;
    // награда всем участникам гильдии пропорционально факту участия (плюс базовая доля)
    rewardAll = { gold: 300 + boss.level * 100, crystals: 15 + boss.level * 5 };
    guild.members.forEach(uid => {
      const m = users[uid];
      if (!m) return;
      m.resources.gold     += rewardAll.gold;
      m.resources.crystals += rewardAll.crystals;
    });
    // новый босс уровнем выше
    guild.boss = newRaidBoss(boss.level + 1);
  }

  const reward = { gold: Math.round(actualDmg / 8), crystals: Math.round(actualDmg / 200) };
  user.resources.gold     += reward.gold;
  user.resources.crystals += reward.crystals;

  res.json({
    result,
    reward,
    damageDealt: actualDmg,
    defeated,
    rewardAll,
    guild: publicGuild(guild),
    user: publicState(user),
  });
});

// ============================================================
//  ЕЖЕДНЕВНЫЙ ВХОД
// ============================================================
app.post('/api/daily/claim', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (user.dailyClaimedToday) return res.status(400).json({ error: 'already claimed today' });

  const dayIdx = ((user.loginStreak || 1) - 1) % 7;
  const reward = DAILY_REWARDS[dayIdx];
  const fortuneBonus = getResearchEffect(user, 'fortune');
  const bonusCrystals = Math.round(reward.crystals * (1 + fortuneBonus));

  user.resources.gold     += reward.gold;
  user.resources.wood     += reward.wood;
  user.resources.stone    += reward.stone;
  user.resources.crystals += bonusCrystals;
  user.dailyClaimedToday = true;

  res.json({ reward: { ...reward, crystals: bonusCrystals }, user: publicState(user) });
});

// ============================================================
//  ГЛОБАЛЬНЫЙ РЕЙТИНГ ИГРОКОВ (PvP)
// ============================================================
app.get('/api/leaderboard', (req, res) => {
  const list = Object.values(users)
    .map(u => ({
      id: u.id,
      firstName: u.firstName,
      power: heroPower(u),
      wins: u.wins || 0,
      losses: u.losses || 0,
      heroCount: u.heroes.length,
    }))
    .sort((a, b) => b.power - a.power)
    .slice(0, 50)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));

  res.json({ leaderboard: list });
});

// ============================================================
//  СУНДУКИ ЗА РАНГ МОЩИ
// ============================================================
app.get('/api/rank/tiers/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const power = heroPower(user);
  const tiers = RANK_TIERS.map(t => ({
    ...t,
    unlocked: power >= t.minPower,
    claimed: (user.claimedRankTiers || []).includes(t.id),
  }));
  res.json({ tiers, power });
});

app.post('/api/rank/claim', (req, res) => {
  const { userId, tierId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const tier = RANK_TIERS.find(t => t.id === tierId);
  if (!tier) return res.status(400).json({ error: 'unknown tier' });

  const power = heroPower(user);
  if (power < tier.minPower) return res.status(400).json({ error: 'power too low' });
  if ((user.claimedRankTiers || []).includes(tierId)) return res.status(400).json({ error: 'already claimed' });

  user.claimedRankTiers = [...(user.claimedRankTiers || []), tierId];
  user.resources.gold     += tier.gold;
  user.resources.crystals += tier.crystals;

  res.json({ tier, user: publicState(user) });
});

// ============================================================
//  КОЛЕСО ФОРТУНЫ
// ============================================================
const WHEEL_SEGMENTS = [
  { id:'gold_s',  label:'100 🪙',   weight:24, reward:{ gold:100 } },
  { id:'gold_m',  label:'400 🪙',   weight:14, reward:{ gold:400 } },
  { id:'wood',    label:'250 🪵',   weight:16, reward:{ wood:250 } },
  { id:'stone',   label:'200 🪨',   weight:16, reward:{ stone:200 } },
  { id:'cryst_s', label:'10 💎',    weight:16, reward:{ crystals:10 } },
  { id:'cryst_m', label:'30 💎',    weight:8,  reward:{ crystals:30 } },
  { id:'cryst_l', label:'80 💎',    weight:3,  reward:{ crystals:80 } },
  { id:'jackpot', label:'💥 ДЖЕКПОТ 300💎', weight:1, reward:{ crystals:300, gold:1000 } },
];
const WHEEL_COOLDOWN_MS = 20 * 60 * 60 * 1000; // 20 часов на бесплатный спин (чуть меньше суток — прощает опоздание)
const WHEEL_SPIN_COST_CRYSTALS = 30; // платный спин, если бесплатный ещё не готов

function rollWheelSegment() {
  const total = WHEEL_SEGMENTS.reduce((s, seg) => s + seg.weight, 0);
  let roll = Math.random() * total;
  for (const seg of WHEEL_SEGMENTS) {
    roll -= seg.weight;
    if (roll <= 0) return seg;
  }
  return WHEEL_SEGMENTS[0];
}

app.get('/api/wheel/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const msLeft = Math.max(0, (user.lastSpinAt || 0) + WHEEL_COOLDOWN_MS - Date.now());
  res.json({
    segments: WHEEL_SEGMENTS.map(s => ({ id:s.id, label:s.label })),
    freeReady: msLeft <= 0,
    msLeft,
    spinCostCrystals: WHEEL_SPIN_COST_CRYSTALS,
  });
});

app.post('/api/wheel/spin', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const msLeft = (user.lastSpinAt || 0) + WHEEL_COOLDOWN_MS - Date.now();
  const isFree = msLeft <= 0;

  if (!isFree) {
    if (user.resources.crystals < WHEEL_SPIN_COST_CRYSTALS) {
      return res.status(400).json({ error: 'not enough crystals', msLeft });
    }
    user.resources.crystals -= WHEEL_SPIN_COST_CRYSTALS;
  }
  user.lastSpinAt = Date.now();

  const segment = rollWheelSegment();
  const r = { ...segment.reward };
  if (r.crystals) r.crystals = Math.round(r.crystals * (1 + getResearchEffect(user, 'fortune')));
  if (r.gold)     user.resources.gold     += r.gold;
  if (r.wood)      user.resources.wood     += r.wood;
  if (r.stone)      user.resources.stone    += r.stone;
  if (r.crystals) user.resources.crystals += r.crystals;

  res.json({
    segmentId: segment.id,
    reward: r,
    wasFree: isFree,
    user: publicState(user),
  });
});

// ============================================================
//  DEBUG — только для тестирования, потом можно убрать
// ============================================================
app.post('/api/debug/give-resources', (req, res) => {
  const { userId, gold=0, wood=0, stone=0, crystals=0 } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  user.resources.gold     += gold;
  user.resources.wood     += wood;
  user.resources.stone    += stone;
  user.resources.crystals += crystals;
  res.json({ user: publicState(user) });
});

// ============================================================
//  УРОВЕНЬ ЗАМКА (шлюз для остального)
// ============================================================
const MAX_CASTLE_LEVEL = 5;
function castleUpgradeCost(level) {
  return Math.round(600 * Math.pow(1.8, level - 1));
}

app.post('/api/castle/upgrade', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);
  autoClaimConstruction(user);
  if (user.constructionQueue) return res.status(400).json({ error: 'Стройка уже идёт', queue: user.constructionQueue });

  const lvl = user.castleLevel || 1;
  if (lvl >= MAX_CASTLE_LEVEL) return res.status(400).json({ error: 'max level' });

  const cost = castleUpgradeCost(lvl);
  if (user.resources.gold < cost) return res.status(400).json({ error: 'not enough gold' });

  user.resources.gold -= cost;
  const duration = castleUpgradeDuration(lvl);
  user.constructionQueue = { type:'castle', key:'castle', targetLevel: lvl+1, finishAt: Date.now() + duration*1000 };
  res.json({ user: publicState(user) });
});

// ============================================================
//  ИССЛЕДОВАТЕЛЬСКИЙ ИНСТИТУТ
// ============================================================
app.get('/api/research/list/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const unlocked = (user.castleLevel || 1) >= RESEARCH_UNLOCK_CASTLE_LVL;
  const nodes = RESEARCH_NODES.map(n => {
    const tier = (user.research && user.research[n.id]) || 0;
    return {
      ...n,
      tier,
      maxed: tier >= n.maxTier,
      nextCost: tier < n.maxTier ? researchCost(n, tier) : null,
      currentEffect: tier * n.effectPerTier,
    };
  });
  res.json({ nodes, unlocked, unlockCastleLevel: RESEARCH_UNLOCK_CASTLE_LVL, categories: RESEARCH_CATEGORIES });
});

app.post('/api/research/upgrade', (req, res) => {
  const { userId, nodeId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if ((user.castleLevel || 1) < RESEARCH_UNLOCK_CASTLE_LVL) {
    return res.status(400).json({ error: `Институт открывается с ${RESEARCH_UNLOCK_CASTLE_LVL} уровня Замка` });
  }
  applyPassiveIncome(user);
  autoClaimResearch(user);
  if (user.researchQueue) return res.status(400).json({ error: 'Исследование уже идёт', queue: user.researchQueue });

  const node = RESEARCH_NODES.find(n => n.id === nodeId);
  if (!node) return res.status(400).json({ error: 'unknown node' });

  const tier = (user.research && user.research[nodeId]) || 0;
  if (tier >= node.maxTier) return res.status(400).json({ error: 'max tier' });

  const cost = researchCost(node, tier);
  if (user.resources[node.costRes] < cost) return res.status(400).json({ error: 'not enough resources' });

  user.resources[node.costRes] -= cost;
  const duration = researchUpgradeDuration(tier);
  user.researchQueue = { nodeId, targetTier: tier+1, finishAt: Date.now() + duration*1000 };

  res.json({ user: publicState(user) });
});

app.post('/api/research/claim', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const claimed = autoClaimResearch(user);
  if (!claimed) return res.status(400).json({ error: 'not ready' });
  res.json({ claimed, user: publicState(user) });
});

app.post('/api/research/speedup', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  autoClaimResearch(user);
  const q = user.researchQueue;
  if (!q) return res.status(400).json({ error: 'nothing to speed up' });

  const secondsLeft = Math.max(0, Math.round((q.finishAt - Date.now())/1000));
  const cost = speedupCost(secondsLeft);
  if (user.resources.crystals < cost) return res.status(400).json({ error: 'not enough crystals' });

  user.resources.crystals -= cost;
  q.finishAt = Date.now();
  const claimed = autoClaimResearch(user);
  res.json({ cost, claimed, user: publicState(user) });
});

// ============================================================
//  ТЕРРИТОРИЯ (шахты без алмазов + расширение)
// ============================================================
const TERRITORY_TYPES = {
  gold:  { rate: 90,  guardBaseHp: 1600, resIcon: '🪙' },
  wood:  { rate: 70,  guardBaseHp: 1400, resIcon: '🪵' },
  stone: { rate: 55,  guardBaseHp: 1300, resIcon: '🪨' },
  iron:  { rate: 62,  guardBaseHp: 1420, resIcon: '⚙️' },
};
const TERRITORY_MAX_SLOTS = 6;         // максимум участков на ресурс
const TERRITORY_CAP_HOURS = 8;         // сколько часов можно копить без сбора

function territoryExpandCost(currentSlots) {
  return Math.round(800 * Math.pow(1.9, currentSlots - 2)); // цена за след. участок (голд)
}

app.get('/api/territory/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({
    territory: user.territory || {},
    territorySlots: user.territorySlots || { gold:2, wood:2, stone:2 },
    maxSlots: TERRITORY_MAX_SLOTS,
  });
});

app.post('/api/territory/expand', (req, res) => {
  const { userId, resType } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!TERRITORY_TYPES[resType]) return res.status(400).json({ error: 'unknown resource' });

  const slots = user.territorySlots[resType] || 2;
  if (slots >= TERRITORY_MAX_SLOTS) return res.status(400).json({ error: 'max slots' });

  const cost = territoryExpandCost(slots);
  if (user.resources.gold < cost) return res.status(400).json({ error: 'not enough gold' });

  user.resources.gold -= cost;
  user.territorySlots[resType] = slots + 1;
  res.json({ user: publicState(user) });
});

// Атака на участок (побеждаем "стража", захватываем)
app.post('/api/territory/attack', (req, res) => {
  const { userId, slotKey, resType, slotIndex, heroUids } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!TERRITORY_TYPES[resType]) return res.status(400).json({ error: 'unknown resource' });

  applyPassiveIncome(user);
  const team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  const buffed = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  const buffedSyn = applySquadSynergy(applyEquipmentToTeam(buffed, user));

  const guardTier = slotIndex + 1;
  const type = TERRITORY_TYPES[resType];
  const guard = [{
    name: `Страж (${resType})`, role: 'tank',
    stats: { str: 30 + guardTier*18, int: 15 + guardTier*10, sta: 40 + guardTier*22, agi: 15 + guardTier*8, acc: 15 + guardTier*8 },
    maxHp: type.guardBaseHp + guardTier * 500,
  }];

  const result = simulateBattle(buffedSyn, guard);
  applyBattleDmg(user, heroUids);
  if (result.winner === 'A') { user.wins = (user.wins||0)+1; user.heroDust = (user.heroDust||0) + 2; } else user.losses = (user.losses||0)+1;

  let captured = false;
  if (result.winner === 'A') {
    captured = true;
    user.territory = user.territory || {};
    user.territory[slotKey] = { claimed: true, claimedAt: Date.now(), resType };
  }

  res.json({ result, captured, user: publicState(user) });
});

app.post('/api/territory/collect', (req, res) => {
  const { userId, slotKey } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const slot = user.territory && user.territory[slotKey];
  if (!slot || !slot.claimed) return res.status(400).json({ error: 'not captured' });

  const type = TERRITORY_TYPES[slot.resType];
  const hoursElapsed = Math.min(TERRITORY_CAP_HOURS, (Date.now() - slot.claimedAt) / 3600000);
  const excavationBonus = getResearchEffect(user, 'excavation');
  const amount = Math.floor(hoursElapsed * type.rate * (1 + excavationBonus));
  if (amount <= 0) return res.json({ amount: 0, user: publicState(user) });

  user.resources[slot.resType] += amount;
  slot.claimedAt = Date.now();

  res.json({ amount, user: publicState(user) });
});

app.post('/api/territory/release', (req, res) => {
  const { userId, slotKey } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (user.territory) delete user.territory[slotKey];
  res.json({ user: publicState(user) });
});

// ============================================================
//  ОСКОЛКИ ГЕРОЕВ — бесплатный путь получения героя (без доната)
// ============================================================
const SHARD_HEROES = {
  0: { templateId: 'mlada',       need: 100 }, // мир 1 (лес) — Млада Пламень, 3★
  1: { templateId: 'ogneslav',    need: 100 }, // мир 2 (пустыня) — Огнеслав Всадник, 3★
  2: { templateId: 'bog_yarosti', need: 150 }, // мир 3 (лёд) — легендарный герой, финал
};

app.post('/api/shards/claim-boss', (req, res) => {
  const { userId, worldIdx } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const cfg = SHARD_HEROES[worldIdx];
  if (!cfg) return res.status(400).json({ error: 'unknown world' });

  const gained = 4 + Math.floor(Math.random() * 5); // 4-8 осколков за победу
  user.heroShards = user.heroShards || {};
  user.heroShards[cfg.templateId] = (user.heroShards[cfg.templateId] || 0) + gained;

  let unlockedHero = null;
  if (user.heroShards[cfg.templateId] >= cfg.need && !user.heroes.find(h => h.templateId === cfg.templateId)) {
    const template = HERO_TEMPLATES.find(t => t.id === cfg.templateId);
    if (template) {
      unlockedHero = addHeroToUser(user, template);
      user.heroShards[cfg.templateId] = 0;
    }
  }

  res.json({ gained, totalShards: user.heroShards[cfg.templateId] || 0, need: cfg.need, unlockedHero, user: publicState(user) });
});

// ============================================================
//  ПОКУПКА АЛМАЗОВ (только этот путь копит VIP-прогресс)
// ============================================================
app.post('/api/shop/buy-crystals', (req, res) => {
  const { userId, crystalsAmount, goldCost } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  const vipDiscount = getVipTier(user).shopDiscount;
  const finalCost = Math.round(goldCost * (1 - vipDiscount));
  if (user.resources.gold < finalCost) return res.status(400).json({ error: 'not enough gold' });

  user.resources.gold -= finalCost;
  user.resources.crystals += crystalsAmount;
  user.lifetimeCrystalsPurchased = (user.lifetimeCrystalsPurchased || 0) + crystalsAmount;

  res.json({ finalCost, user: publicState(user) });
});

app.post('/api/shop/buy-pack', (req, res) => {
  const { userId, goldCost, give = {} } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  const cost = Math.round(Number(goldCost) || 0);
  if (cost <= 0) return res.status(400).json({ error: 'invalid cost' });
  if (user.resources.gold < cost) return res.status(400).json({ error: 'not enough gold' });

  user.resources.gold -= cost;
  if (give.summonCards) user.resources.summonCards = (user.resources.summonCards || 0) + give.summonCards;
  if (give.wood) user.resources.wood += give.wood;
  if (give.stone) user.resources.stone += give.stone;
  if (give.gold) user.resources.gold += give.gold;
  if (give.crystals) user.resources.crystals += give.crystals;

  saveDataToDisk();
  res.json({ user: publicState(user) });
});

app.get('/api/vip/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ vip: getVipProgress(user), levels: VIP_LEVELS });
});

// ============================================================
//  БАШНЯ — много этажей ПвЕ, отдельно от карты мира.
//  Новый этаж даёт алмазы (мало, но честно), старые можно фармить на золото/дерево/камень.
// ============================================================
const TOWER_BOSS_EVERY = 10;

function towerEnemyStats(floor, teamAvgLevel) {
  const isBoss = floor % TOWER_BOSS_EVERY === 0;
  const scale = Math.pow(1.09, floor); // экспонента круче обычной карты — башня должна ощутимо усложняться
  const mult  = isBoss ? 2.6 : 1;
  return {
    isBoss,
    str: Math.round((12 + teamAvgLevel * 1.4) * scale * mult),
    int: Math.round((8  + teamAvgLevel) * scale * mult),
    sta: Math.round((14 + teamAvgLevel * 1.6) * scale * mult),
    agi: Math.round((10 + teamAvgLevel) * scale * mult),
    acc: Math.round((10 + teamAvgLevel) * scale * mult),
    maxHp: Math.round((600 + teamAvgLevel * 70) * scale * mult),
  };
}

app.get('/api/tower/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ towerFloor: user.towerFloor || 0, bossEvery: TOWER_BOSS_EVERY });
});

app.post('/api/tower/fight', (req, res) => {
  const { userId, floor, heroUids, focusTargetName } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  const currentFloor = user.towerFloor || 0;
  if (floor > currentFloor + 1) return res.status(400).json({ error: 'floor locked' });
  if (floor < 1) return res.status(400).json({ error: 'invalid floor' });

  let team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  team = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat,
    { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  team = applyEquipmentToTeam(team, user);
  team = applySquadSynergy(team);

  const ctx = { floor, isBoss: floor % 10 === 0 };
  const difficulty = pveDifficulty(user, ctx);
  const enemies = buildEnemyHeroTeam(user, { ...ctx, difficulty, forceCount: ctx.isBoss ? 1 : undefined });

  const result = simulateBattle(team, enemies, focusTargetName || null);
  applyBattleDmg(user, heroUids);
  if (result.winner === 'A') { user.wins = (user.wins||0)+1; user.heroDust = (user.heroDust||0) + 2; } else user.losses = (user.losses||0)+1;

  const isNewFloor = result.winner === 'A' && floor === currentFloor + 1;
  const reward = {
    gold: 60 + floor * 12,
    wood: 20 + Math.floor(floor * 3),
    stone: 15 + Math.floor(floor * 2),
    crystals: 0,
  };
  if (isNewFloor) {
    reward.crystals = ctx.isBoss ? 8 : 2; // алмазы — только за новый этаж, боссы дают больше
    user.towerFloor = floor;
  }

  if (result.winner === 'A') {
    user.resources.gold  += reward.gold;
    user.resources.wood  += reward.wood;
    user.resources.stone += reward.stone;
    user.resources.crystals += reward.crystals;
  }

  const battleMeta = {
    backgroundTheme: battleBackgroundTheme({ difficulty, floor }),
    difficulty,
    enemies: enemyPreviewFromTeam(enemies),
  };

  res.json({ result, reward, isNewFloor, isBoss: ctx.isBoss, battleMeta, user: publicState(user) });
});

// ============================================================
//  ЭКСПЕРТИЗА ГЕРОЯ — дерево талантов поверх уровня
// ============================================================
app.post('/api/hero/expertise/allocate', (req, res) => {
  const { userId, heroUid, stat } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!['str','int','sta','agi','acc'].includes(stat)) return res.status(400).json({ error: 'unknown stat' });

  const hero = user.heroes.find(h => h.uid === heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });

  hero.expertise = hero.expertise || { str:0, int:0, sta:0, agi:0, acc:0 };
  const earned = expertisePointsEarned(hero.level);
  const spent  = expertisePointsSpent(hero.expertise);
  if (spent >= earned) return res.status(400).json({ error: 'no points available' });

  hero.expertise[stat] += 1;
  res.json({ user: publicState(user) });
});

app.post('/api/hero/expertise/reset', (req, res) => {
  const { userId, heroUid } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const hero = user.heroes.find(h => h.uid === heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });

  const spent = expertisePointsSpent(hero.expertise);
  if (spent === 0) return res.status(400).json({ error: 'nothing to reset' });

  const cost = spent * 40; // алмазы за сброс — пропорционально вложенным очкам
  if (user.resources.crystals < cost) return res.status(400).json({ error: 'not enough crystals' });

  user.resources.crystals -= cost;
  hero.expertise = { str:0, int:0, sta:0, agi:0, acc:0 };
  res.json({ cost, user: publicState(user) });
});

// ============================================================
//  ЗВЁЗДЫ ГЕРОЯ ЗА ПЫЛЬ — вручную, вместо автослияния дублей
// ============================================================
app.post('/api/hero/star-up', (req, res) => {
  const { userId, heroUid } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const hero = user.heroes.find(h => h.uid === heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });
  if (hero.stars >= hero.maxStars) return res.status(400).json({ error: 'max stars' });
  // Пыль работает только для обычных/редких (maxStars=5). Эпические и легендарные качаются только слиянием реальных дублей.
  if (hero.maxStars > 5) return res.status(400).json({ error: 'Эпических и легендарных героев можно улучшать только слиянием карт из рюкзака' });

  const cost = starUpCost(hero);
  if ((user.heroDust || 0) < cost) return res.status(400).json({ error: 'not enough dust' });

  user.heroDust -= cost;
  hero.stars += 1;
  res.json({ user: publicState(user) });
});

// ============================================================
//  РЮКЗАК — дубликаты героев, слияние в звёзды, разрушение на пыль
// ============================================================
function backpackExpandCost(currentSlots) {
  const purchases = Math.max(0, Math.round((currentSlots - 40) / 10));
  return Math.round(250 * Math.pow(1.15, purchases));
}

app.get('/api/backpack/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const usedSlots = Object.values(user.backpack || {}).filter(c => c > 0).length;
  res.json({
    backpack: user.backpack || {},
    slotsUsed: usedSlots,
    slotsMax: user.backpackSlots || 40,
    expandCost: backpackExpandCost(user.backpackSlots || 40),
  });
});

app.post('/api/backpack/expand', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const cost = backpackExpandCost(user.backpackSlots || 40);
  if (user.resources.crystals < cost) return res.status(400).json({ error: 'not enough crystals' });
  user.resources.crystals -= cost;
  user.backpackSlots = (user.backpackSlots || 40) + 10;
  res.json({ cost, user: publicState(user) });
});

// Слияние: тратим (currentStars+1) карт этого героя из рюкзака, звезда +1.
// До 5 звёзд (золото) можно всем, дальше (синие, до 10) — только maxStars>5 (эпик/легендарный).
app.post('/api/hero/fuse', (req, res) => {
  const { userId, heroUid } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const hero = user.heroes.find(h => h.uid === heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });
  if (hero.stars >= hero.maxStars) return res.status(400).json({ error: 'max stars' });

  const need = fusionCardsNeeded(hero.stars);
  const have = (user.backpack && user.backpack[hero.templateId]) || 0;
  if (have < need) return res.status(400).json({ error: `Нужно ${need} карт в рюкзаке, есть ${have}` });

  user.backpack[hero.templateId] -= need;
  hero.stars += 1;
  res.json({ user: publicState(user), cardsUsed: need });
});

// Разрушение дублей на пыль — только для обычных/редких (у эпиков/легендарок ценность выше, только слияние)
app.post('/api/backpack/destroy', (req, res) => {
  const { userId, templateId, amount } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const template = HERO_TEMPLATES.find(t => t.id === templateId);
  if (!template) return res.status(400).json({ error: 'unknown hero' });
  if (template.maxStars > 5) return res.status(400).json({ error: 'Эпических и легендарных нельзя разрушать — только сливать' });

  const have = (user.backpack && user.backpack[templateId]) || 0;
  const n = Math.max(1, Math.min(amount || 1, have));
  if (have < n) return res.status(400).json({ error: 'not enough cards' });

  user.backpack[templateId] -= n;
  const dustPerCard = 15;
  const dustGained = n * dustPerCard;
  user.heroDust = (user.heroDust || 0) + dustGained;
  res.json({ dustGained, user: publicState(user) });
});

// ============================================================
//  АМУЛЕТЫ (раздел экипировки — Кузница)
// ============================================================
app.get('/api/amulets/list/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const amulets = AMULETS.map(a => {
    const level = (user.amulets && user.amulets[a.id]) || 0;
    return {
      ...a,
      desc: a.desc(level),
      level,
      maxed: level >= a.maxLevel,
      nextCost: level < a.maxLevel ? amuletUpgradeCost(a, level) : null,
    };
  });
  res.json({ amulets, slotsUsed: usedAmuletSlots(user), maxSlots: AMULET_MAX_SLOTS });
});

app.post('/api/amulets/upgrade', (req, res) => {
  const { userId, amuletId, lordLevel } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const amulet = AMULETS.find(a => a.id === amuletId);
  if (!amulet) return res.status(400).json({ error: 'unknown amulet' });

  const level = (user.amulets && user.amulets[amuletId]) || 0;
  if (level === 0 && (lordLevel || 1) < amulet.unlockLordLevel) {
    return res.status(400).json({ error: `Нужен Лорд ${amulet.unlockLordLevel} уровня` });
  }
  // При первой покупке (level 0 → 1) проверяем, хватает ли свободных слотов
  if (level === 0) {
    const used = usedAmuletSlots(user);
    if (used + amulet.slots > AMULET_MAX_SLOTS) {
      return res.status(400).json({ error: `Не хватает мест (нужно ${amulet.slots}, свободно ${AMULET_MAX_SLOTS - used})` });
    }
  }
  if (level >= amulet.maxLevel) return res.status(400).json({ error: 'max level' });

  const cost = amuletUpgradeCost(amulet, level);
  if (user.resources[amulet.costRes] < cost) return res.status(400).json({ error: 'not enough resources' });

  user.resources[amulet.costRes] -= cost;
  user.amulets = user.amulets || {};
  user.amulets[amuletId] = level + 1;

  res.json({ user: publicState(user) });
});

// ============================================================
//  ВОЛНЫ БОЯ — сражаешься с усложняющимися волнами подряд, пока не проиграешь.
//  Между волнами отряд восстанавливается (каждая волна — отдельный честный бой),
//  но противники с каждой волной сильнее. Награда растёт с числом пройденных волн.
// ============================================================
const WAVES_MAX = 10;
const WAVES_SCALE_PER_WAVE = 0.15; // +15% силы врага за каждую волну

app.post('/api/battle/waves', (req, res) => {
  const { userId, heroUids } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  let team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  team = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat,
    { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  team = applyEquipmentToTeam(team, user);
  team = applySquadSynergy(team);

  const avg = team.reduce((s,h) => s+h.level, 0) / team.length;
  const waves = [];
  let wavesWon = 0;

  for (let waveNum = 1; waveNum <= WAVES_MAX; waveNum++) {
    const waveScale = 1 + (waveNum - 1) * WAVES_SCALE_PER_WAVE;
    const enemies = buildEnemyHeroTeam(user, { waveNum, waveScale, difficulty: pveDifficulty(user, { waveNum }) });

    const result = simulateBattle(team, enemies);
    waves.push({ waveNum, winner: result.winner, log: waveNum === 1 ? result.log : undefined }); // полный лог только первой волны, чтобы не раздувать ответ
    if (result.winner !== 'A') break;
    wavesWon = waveNum;
  }

  applyBattleDmg(user, heroUids);
  if (wavesWon > 0) user.wins = (user.wins||0) + 1; else user.losses = (user.losses||0) + 1;

  const reward = {
    gold: 60 * wavesWon + Math.round(avg * 4 * wavesWon),
    wood: 20 * wavesWon,
    stone: 15 * wavesWon,
    crystals: wavesWon >= 5 ? Math.floor(wavesWon / 5) * 3 : 0, // мелкая капля алмазов за каждые 5 волн
  };
  user.resources.gold  += reward.gold;
  user.resources.wood  += reward.wood;
  user.resources.stone += reward.stone;
  user.resources.crystals += reward.crystals;

  res.json({ wavesWon, maxWaves: WAVES_MAX, waves, reward, user: publicState(user) });
});

// ============================================================
//  КОРОЛЕВСТВО — временно отключено (в разработке)
// ============================================================
const KINGDOM_ENABLED = false;

const KINGDOM_SIZE = 22;
const KINGDOM_MAP_VERSION = 7;
const MARCH_MS_PER_CELL = 1500;
const KINGDOM_MINE_COUNT = 48;
const CASTLE_X = Math.floor(KINGDOM_SIZE / 2);
const CASTLE_Y = KINGDOM_SIZE - 3;

const KINGDOM_MINE_TYPES = ['gold', 'stone', 'wood', 'iron'];

let kingdomRngState = 4242;
function kingdomRnd() {
  kingdomRngState = (kingdomRngState * 1103515245 + 12345) & 0x7fffffff;
  return kingdomRngState / 0x7fffffff;
}

function kingdomTerrainKind(x, y) {
  return kingdomWorld.terrain?.[`${x},${y}`] || 'grass';
}

function kingdomTerrainBlocked(x, y) {
  const k = kingdomTerrainKind(x, y);
  return k === 'river' || k === 'mountain';
}

function kingdomTerrainWalkable(x, y) {
  const k = kingdomTerrainKind(x, y);
  return k === 'grass' || k === 'road' || k === 'bridge' || k === 'forest';
}

function setTerrain(grid, x, y, kind) {
  if (x < 0 || y < 0 || x >= KINGDOM_SIZE || y >= KINGDOM_SIZE) return;
  if (kind === 'grass') return;
  if (grid[y][x] === 'mountain' && kind !== 'mountain') return;
  grid[y][x] = kind;
}

function growTerrainCluster(grid, kind, cx, cy, radius, count) {
  if (cx < 0 || cy < 0 || cx >= KINGDOM_SIZE || cy >= KINGDOM_SIZE) return;
  if (grid[cy][cx] === 'river' && kind !== 'bridge') return;
  setTerrain(grid, cx, cy, kind);
  const cells = [[cx, cy]];
  let placed = 1;
  let guard = 0;
  while (placed < count && cells.length && guard < count * 14) {
    guard += 1;
    const [px, py] = cells[Math.floor(kingdomRnd() * cells.length)];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const [dx, dy] = dirs[Math.floor(kingdomRnd() * dirs.length)];
    const nx = px + dx;
    const ny = py + dy;
    if (nx < 0 || nx >= KINGDOM_SIZE || ny < 0 || ny >= KINGDOM_SIZE) continue;
    if (grid[ny][nx] !== 'grass') continue;
    if (Math.abs(nx - cx) + Math.abs(ny - cy) > radius) continue;
    if (Math.abs(nx - CASTLE_X) + Math.abs(ny - CASTLE_Y) < 2) continue;
    setTerrain(grid, nx, ny, kind);
    cells.push([nx, ny]);
    placed += 1;
  }
}

function carveDiagonalRiver(grid) {
  let x = 2;
  let y = 2;
  for (let i = 0; i < KINGDOM_SIZE * 2; i += 1) {
    if (x < 1 || x >= KINGDOM_SIZE - 1 || y < 1 || y >= KINGDOM_SIZE - 1) break;
    setTerrain(grid, x, y, 'river');
    if (x + 1 < KINGDOM_SIZE - 1) setTerrain(grid, x + 1, y, 'river');
    if (y + 1 < KINGDOM_SIZE - 1) setTerrain(grid, x, y + 1, 'river');
    x += 1;
    y += kingdomRnd() < 0.35 ? 0 : 1;
    if (kingdomRnd() < 0.18) x += kingdomRnd() < 0.5 ? -1 : 1;
  }
}

function kingdomInBounds(x, y) {
  return x >= 0 && x < KINGDOM_SIZE && y >= 0 && y < KINGDOM_SIZE;
}

function carveRoad(grid, x0, y0, x1, y1) {
  let x = x0;
  let y = y0;
  x1 = Math.min(KINGDOM_SIZE - 1, Math.max(0, x1));
  y1 = Math.min(KINGDOM_SIZE - 1, Math.max(0, y1));
  let guard = 0;
  while ((x !== x1 || y !== y1) && guard < KINGDOM_SIZE * 4) {
    guard += 1;
    if (!kingdomInBounds(x, y)) break;
    if (grid[y][x] === 'river') grid[y][x] = 'bridge';
    else if (grid[y][x] === 'grass' || grid[y][x] === 'forest') grid[y][x] = 'road';
    if (x < x1) x += 1;
    else if (x > x1) x -= 1;
    else if (y < y1) y += 1;
    else if (y > y1) y -= 1;
  }
  if (kingdomInBounds(x, y)) {
    if (grid[y][x] === 'river') grid[y][x] = 'bridge';
    else if (grid[y][x] !== 'mountain') grid[y][x] = 'road';
  }
}

function generateKingdomTerrain() {
  kingdomWorld.terrain = {};
  kingdomWorld.garrisons = [];
  const grid = Array.from({ length: KINGDOM_SIZE }, () => Array(KINGDOM_SIZE).fill('grass'));

  for (let x = 2; x < KINGDOM_SIZE - 2; x += 4) {
    growTerrainCluster(grid, 'mountain', x, 1, 2, 4 + Math.floor(kingdomRnd() * 3));
    growTerrainCluster(grid, 'mountain', KINGDOM_SIZE - 2, x, 2, 4 + Math.floor(kingdomRnd() * 3));
  }

  let rx = 3;
  let ry = 4;
  for (let i = 0; i < KINGDOM_SIZE * 2; i += 1) {
    if (rx < 2 || rx >= KINGDOM_SIZE - 2 || ry < 2 || ry >= KINGDOM_SIZE - 2) break;
    setTerrain(grid, rx, ry, 'river');
    rx += 1;
    if (kingdomRnd() < 0.4) ry += 1;
  }

  const forestSpots = [
    [5, 8], [10, 6], [16, 7], [18, 11], [7, 14], [13, 16], [19, 17],
    [8, 11], [14, 10], [17, 14], [11, 18], [19, 8],
  ];
  forestSpots.forEach(([fx, fy]) => {
    if (grid[fy]?.[fx] === 'grass') growTerrainCluster(grid, 'forest', fx, fy, 3, 3 + Math.floor(kingdomRnd() * 3));
  });

  const roadTargets = [[8, 17], [14, 13], [18, 10], [19, 15], [10, 7], [17, 18], [20, 12]];
  roadTargets.forEach(([tx, ty]) => carveRoad(grid, CASTLE_X, CASTLE_Y, tx, ty));

  for (let y = 0; y < KINGDOM_SIZE; y += 1) {
    for (let x = 0; x < KINGDOM_SIZE; x += 1) {
      if (grid[y][x] !== 'grass') kingdomWorld.terrain[`${x},${y}`] = grid[y][x];
    }
  }

  kingdomWorld.garrisons = [
    { x: 10, y: 15 }, { x: 16, y: 12 }, { x: 19, y: 16 }, { x: 12, y: 18 },
  ];
}

function scatterKingdomMines() {
  const candidates = [];
  for (let y = 0; y < KINGDOM_SIZE; y += 1) {
    for (let x = 0; x < KINGDOM_SIZE; x += 1) {
      if (Math.abs(x - CASTLE_X) + Math.abs(y - CASTLE_Y) < 2) continue;
      if (!kingdomTerrainWalkable(x, y)) continue;
      candidates.push({ x, y });
    }
  }
  candidates.sort(() => kingdomRnd() - 0.5);

  const levels = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7];
  const placed = [];
  let mi = 0;

  function placeAt(c) {
    const resType = KINGDOM_MINE_TYPES[mi % KINGDOM_MINE_TYPES.length];
    const level = levels[mi % levels.length];
    kingdomWorld.nodes[`mine_${mi}`] = {
      id: `mine_${mi}`,
      type: 'mine',
      x: c.x,
      y: c.y,
      resType,
      level,
      ownerId: null,
      ownerName: null,
      guildTag: null,
    };
    placed.push(c);
    mi += 1;
  }

  for (let minDist = 3; minDist >= 2 && mi < KINGDOM_MINE_COUNT; minDist -= 1) {
    for (const c of candidates) {
      if (mi >= KINGDOM_MINE_COUNT) break;
      if (placed.some(p => p.x === c.x && p.y === c.y)) continue;
      if (placed.some(p => Math.abs(p.x - c.x) + Math.abs(p.y - c.y) < minDist)) continue;
      placeAt(c);
    }
  }
  for (const c of candidates) {
    if (mi >= KINGDOM_MINE_COUNT) break;
    if (placed.some(p => p.x === c.x && p.y === c.y)) continue;
    placeAt(c);
  }
  console.log(`  ⛏️  Размещено шахт: ${mi} / ${KINGDOM_MINE_COUNT}`);
}

function rebuildKingdomMapIfNeeded() {
  if (kingdomWorld.version === KINGDOM_MAP_VERSION) return;
  Object.keys(kingdomWorld.nodes).forEach(k => delete kingdomWorld.nodes[k]);
  kingdomWorld.marches = {};
  kingdomWorld.nextMarchId = 1;
  kingdomWorld.version = KINGDOM_MAP_VERSION;
  kingdomRngState = 4242;
  generateKingdomTerrain();
  scatterKingdomMines();
  console.log(`🗺️  Карта v${KINGDOM_MAP_VERSION}: ${KINGDOM_SIZE}×${KINGDOM_SIZE}, ${KINGDOM_MINE_COUNT} шахт`);
}

function ensureKingdomCamp(user) {
  if (!user.kingdomCity || user.kingdomCity.x >= KINGDOM_SIZE || user.kingdomCity.y >= KINGDOM_SIZE) {
    user.kingdomCity = { x: CASTLE_X, y: CASTLE_Y };
  }
  return user.kingdomCity;
}

function kingdomGuildTag(userId) {
  const u = users[userId];
  if (!u?.guildId || !guilds[u.guildId]) return null;
  return guilds[u.guildId].name.slice(0, 10);
}

function findKingdomNodeAt(x, y) {
  return Object.values(kingdomWorld.nodes).find(n => n.type === 'mine' && n.x === x && n.y === y);
}

function kingdomMarchDist(x1, y1, x2, y2) {
  return Math.abs(x2 - x1) + Math.abs(y2 - y1);
}

function kingdomTravelMs(fromX, fromY, toX, toY) {
  const cells = kingdomMarchDist(fromX, fromY, toX, toY);
  return Math.max(5000, cells * MARCH_MS_PER_CELL);
}

function getUserActiveMarch(userId) {
  const now = Date.now();
  return Object.values(kingdomWorld.marches).find(m => m.userId === userId && now < m.arriveAt) || null;
}

function publicKingdomMarch(march, now = Date.now()) {
  const span = march.arriveAt - march.departAt;
  const t = span <= 0 ? 1 : Math.min(1, Math.max(0, (now - march.departAt) / span));
  return {
    id: march.id,
    userId: march.userId,
    userName: march.userName,
    guildTag: march.guildTag,
    fromX: march.fromX,
    fromY: march.fromY,
    toX: march.toX,
    toY: march.toY,
    x: march.fromX + (march.toX - march.fromX) * t,
    y: march.fromY + (march.toY - march.fromY) * t,
    progress: t,
    departAt: march.departAt,
    arriveAt: march.arriveAt,
    msLeft: Math.max(0, march.arriveAt - now),
    purpose: march.purpose,
  };
}

function runKingdomGuardBattle(user, heroUids, node) {
  applyPassiveIncome(user);
  let team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return { winner: 'B', captured: false };
  team = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat,
    { defense: getResearchEffect(user, 'defense'), precision: getResearchEffect(user, 'precision') + getAmuletEffect(user, 'seal_piercing'), evasion: getResearchEffect(user, 'evasion') });
  team = applyEquipmentToTeam(team, user);
  team = applySquadSynergy(team);

  const guardTier = node.level || 1;
  const type = TERRITORY_TYPES[node.resType] || TERRITORY_TYPES.gold;
  const guard = [{
    name: `Страж шахты (${node.resType})`,
    stats: { str: 30 + guardTier * 18, int: 15 + guardTier * 10, sta: 40 + guardTier * 22, agi: 15 + guardTier * 8, acc: 15 + guardTier * 8 },
    maxHp: type.guardBaseHp + guardTier * 500,
  }];
  const result = simulateBattle(team, guard);
  applyBattleDmg(user, heroUids);
  if (result.winner === 'A') {
    user.wins = (user.wins || 0) + 1;
    user.heroDust = (user.heroDust || 0) + 2;
  } else {
    user.losses = (user.losses || 0) + 1;
  }
  return { winner: result.winner, captured: result.winner === 'A', result };
}

function resolveKingdomMarch(march) {
  const user = users[march.userId];
  if (!user) return { ok: false };
  const node = findKingdomNodeAt(march.toX, march.toY);
  if (!node || node.type !== 'mine') {
    return { ok: true, message: 'arrived' };
  }
  if (node.ownerId === march.userId) {
    return { ok: true, message: 'already_owned' };
  }
  if (!march.heroUids?.length) {
    return { ok: true, message: 'no_heroes' };
  }

  if (!node.ownerId) {
    const battle = runKingdomGuardBattle(user, march.heroUids, node);
    if (battle.captured) {
      node.ownerId = march.userId;
      node.ownerName = user.firstName;
      node.guildTag = kingdomGuildTag(march.userId);
      node.claimedAt = Date.now();
    }
    return { ok: true, captured: battle.captured, battle: battle.result };
  }

  const defender = users[node.ownerId];
  if (!defender) {
    node.ownerId = march.userId;
    node.ownerName = user.firstName;
    node.guildTag = kingdomGuildTag(march.userId);
    node.claimedAt = Date.now();
    return { ok: true, captured: true };
  }

  let atkTeam = user.heroes
    .filter(h => march.heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!atkTeam.length) return { ok: true, message: 'no_heroes' };
  atkTeam = applyBuildingCombatBonus(atkTeam, user.buildings, true, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat,
    { defense: getResearchEffect(user, 'defense'), precision: getResearchEffect(user, 'precision') + getAmuletEffect(user, 'seal_piercing'), evasion: getResearchEffect(user, 'evasion') });
  atkTeam = applySquadSynergy(applyEquipmentToTeam(atkTeam, user));

  const defHeroes = defender.heroes.slice(0, 3);
  let defTeam = defHeroes.map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, defender.buildings.kazarma.level) }));
  defTeam = applyBuildingCombatBonus(defTeam, defender.buildings, true, getResearchEffect(defender, 'combat_power'), getVipTier(defender).bonusCombat,
    { defense: getResearchEffect(defender, 'defense'), precision: getResearchEffect(defender, 'precision') + getAmuletEffect(defender, 'seal_piercing'), evasion: getResearchEffect(defender, 'evasion') });
  defTeam = applySquadSynergy(applyEquipmentToTeam(defTeam, defender));

  const result = simulateBattle(atkTeam, defTeam);
  applyBattleDmg(user, march.heroUids);
  if (result.winner === 'A') {
    user.wins = (user.wins || 0) + 1;
    node.ownerId = march.userId;
    node.ownerName = user.firstName;
    node.guildTag = kingdomGuildTag(march.userId);
    node.claimedAt = Date.now();
    defender.losses = (defender.losses || 0) + 1;
  } else {
    user.losses = (user.losses || 0) + 1;
    defender.wins = (defender.wins || 0) + 1;
  }
  return { ok: true, captured: result.winner === 'A', battle: result };
}

function processKingdomMarches() {
  const now = Date.now();
  const done = [];
  Object.entries(kingdomWorld.marches).forEach(([id, march]) => {
    if (now >= march.arriveAt) {
      resolveKingdomMarch(march);
      done.push(id);
    }
  });
  done.forEach(id => delete kingdomWorld.marches[id]);
}

function publicKingdomNode(n, viewerId) {
  const rate = n.type === 'mine' && n.resType ? kingdomMineRate(n) : 0;
  const accumulated = n.type === 'mine' ? kingdomMineAccumulated(n) : 0;
  return {
    id: n.id,
    type: n.type,
    x: n.x,
    y: n.y,
    resType: n.resType || null,
    level: n.level || 1,
    ownerId: n.ownerId || null,
    ownerName: n.ownerName || null,
    guildTag: n.guildTag || null,
    isMine: n.ownerId === viewerId,
    rate,
    accumulated: n.ownerId === viewerId ? accumulated : 0,
    claimedAt: n.claimedAt || null,
  };
}

function kingdomMineRate(node) {
  const type = TERRITORY_TYPES[node.resType];
  if (!type) return 40;
  return Math.round(type.rate * (1 + ((node.level || 1) - 1) * 0.12));
}

function kingdomMineAccumulated(node) {
  if (!node.ownerId || !node.claimedAt) return 0;
  const hours = Math.min(TERRITORY_CAP_HOURS, (Date.now() - node.claimedAt) / 3600000);
  return Math.floor(hours * kingdomMineRate(node));
}

function buildKingdomViewPayload(userId) {
  const user = users[userId];
  if (!user) return null;
  const camp = ensureKingdomCamp(user);
  const now = Date.now();

  const nodes = Object.values(kingdomWorld.nodes)
    .filter(n => n.type === 'mine')
    .map(n => publicKingdomNode(n, userId));

  const marches = Object.values(kingdomWorld.marches)
    .map(m => publicKingdomMarch(m, now));

  const myMarch = getUserActiveMarch(userId);
  const mineTotal = nodes.length;

  const terrain = Object.entries(kingdomWorld.terrain || {}).map(([key, kind]) => {
    const [x, y] = key.split(',').map(Number);
    return { x, y, kind };
  });

  const ownedMines = Object.values(kingdomWorld.nodes).filter(n => n.type === 'mine' && n.ownerId === userId);
  const passiveRates = { gold: 0, wood: 0, stone: 0, iron: 0 };
  let totalAccumulated = 0;
  ownedMines.forEach(n => {
    passiveRates[n.resType] = (passiveRates[n.resType] || 0) + kingdomMineRate(n);
    totalAccumulated += kingdomMineAccumulated(n);
  });

  return {
    size: KINGDOM_SIZE,
    mineTotal,
    msPerCell: MARCH_MS_PER_CELL,
    castle: camp,
    camp,
    garrisons: kingdomWorld.garrisons || [],
    terrain,
    passiveRates,
    totalAccumulated,
    nodes,
    marches,
    myMarch: myMarch ? publicKingdomMarch(myMarch, now) : null,
    ts: now,
  };
}

app.get('/api/kingdom/view', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).json({ error: 'В разработке' });
  processKingdomMarches();
  const { userId } = req.query;
  if (!users[userId]) return res.status(404).json({ error: 'not found' });
  const payload = buildKingdomViewPayload(userId);
  res.json(payload);
});

app.get('/api/kingdom/stream', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).end();
  const { userId } = req.query;
  if (!users[userId]) return res.status(404).end();

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const push = () => {
    processKingdomMarches();
    const payload = buildKingdomViewPayload(userId);
    if (payload) res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  push();
  const timer = setInterval(push, 1500);
  req.on('close', () => clearInterval(timer));
});

app.post('/api/kingdom/collect', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).json({ error: 'В разработке' });
  processKingdomMarches();
  const { userId, nodeId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const node = kingdomWorld.nodes[nodeId];
  if (!node || node.type !== 'mine') return res.status(400).json({ error: 'not a mine' });
  if (node.ownerId !== userId) return res.status(400).json({ error: 'not your mine' });

  const amount = kingdomMineAccumulated(node);
  if (amount <= 0) return res.json({ amount: 0, user: publicState(user) });

  user.resources[node.resType] = (user.resources[node.resType] || 0) + amount;
  node.claimedAt = Date.now();
  saveDataToDisk();

  res.json({ amount, resType: node.resType, user: publicState(user) });
});

app.post('/api/kingdom/collect-all', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).json({ error: 'В разработке' });
  processKingdomMarches();
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const collected = { gold: 0, wood: 0, stone: 0, iron: 0 };
  Object.values(kingdomWorld.nodes).forEach(node => {
    if (node.type !== 'mine' || node.ownerId !== userId) return;
    const amount = kingdomMineAccumulated(node);
    if (amount <= 0) return;
    user.resources[node.resType] = (user.resources[node.resType] || 0) + amount;
    collected[node.resType] = (collected[node.resType] || 0) + amount;
    node.claimedAt = Date.now();
  });

  const total = collected.gold + collected.wood + collected.stone + (collected.iron || 0);
  if (total > 0) saveDataToDisk();
  res.json({ collected, total, user: publicState(user) });
});

app.post('/api/kingdom/march', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).json({ error: 'В разработке' });
  processKingdomMarches();
  const { userId, toX, toY, heroUids = [] } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  ensureKingdomCamp(user);

  if (getUserActiveMarch(userId)) {
    return res.status(400).json({ error: 'Отряд уже в походе' });
  }

  const tx = Math.round(Number(toX));
  const ty = Math.round(Number(toY));
  if (!Number.isFinite(tx) || !Number.isFinite(ty) || tx < 0 || ty < 0 || tx >= KINGDOM_SIZE || ty >= KINGDOM_SIZE) {
    return res.status(400).json({ error: 'Клетка вне карты' });
  }

  if (kingdomTerrainBlocked(tx, ty)) {
    return res.status(400).json({ error: 'Нельзя идти на гору или реку' });
  }

  const fromX = user.kingdomCity.x;
  const fromY = user.kingdomCity.y;
  if (fromX === tx && fromY === ty) {
    return res.status(400).json({ error: 'Это ваш лагерь' });
  }

  const targetNode = findKingdomNodeAt(tx, ty);
  const uids = Array.isArray(heroUids) ? heroUids.slice(0, 3) : [];

  if (!targetNode) {
    return res.status(400).json({ error: 'Здесь нет шахты — выбери рудник' });
  }

  let purpose = 'move';
  if (targetNode.ownerId !== userId) {
    purpose = 'attack';
    if (!uids.length) return res.status(400).json({ error: 'Выбери героев для похода' });
    const team = user.heroes.filter(h => uids.includes(h.uid));
    if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  } else {
    return res.status(400).json({ error: 'Эта шахта уже ваша' });
  }

  const now = Date.now();
  const id = `m_${kingdomWorld.nextMarchId++}`;
  const travelMs = kingdomTravelMs(fromX, fromY, tx, ty);

  kingdomWorld.marches[id] = {
    id,
    userId,
    userName: user.firstName,
    guildTag: kingdomGuildTag(userId),
    fromX, fromY,
    toX: tx, toY: ty,
    heroUids: uids,
    purpose,
    departAt: now,
    arriveAt: now + travelMs,
  };

  res.json({
    march: publicKingdomMarch(kingdomWorld.marches[id], now),
    travelSec: Math.ceil(travelMs / 1000),
    user: publicState(user),
  });
});

app.post('/api/kingdom/goto', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).json({ error: 'В разработке' });
  const { userId, x, y } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  ensureKingdomCamp(user);
  const tx = Math.round(Number(x));
  const ty = Math.round(Number(y));
  if (!Number.isFinite(tx) || !Number.isFinite(ty) || tx < 0 || ty < 0 || tx >= KINGDOM_SIZE || ty >= KINGDOM_SIZE) {
    return res.status(400).json({ error: 'Клетка вне карты' });
  }
  res.json({ x: tx, y: ty, camp: user.kingdomCity });
});

const PORT = process.env.PORT || 3001;

// ── Загружаем сохранённый прогресс перед стартом сервера ──
loadDataFromDisk();
if (KINGDOM_ENABLED) {
  rebuildKingdomMapIfNeeded();
  Object.values(users).forEach(u => ensureKingdomCamp(u));
}

// ── Автосохранение каждые 15 секунд, пока сервер работает ──
setInterval(saveDataToDisk, 15000);
if (KINGDOM_ENABLED) setInterval(processKingdomMarches, 2000);

// ── Сохраняем прогресс перед остановкой сервера (Ctrl+C, перезапуск и т.д.) ──
function gracefulShutdown() {
  console.log('\n💾  Сохраняем прогресс перед выходом…');
  saveDataToDisk();
  process.exit(0);
}
process.on('SIGINT',  gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

if (process.env.VERCEL) {
  module.exports = app;
} else {
  app.listen(PORT, () => {
    console.log(`⚔️ Age of Blood - сервер запущен на порту ${PORT}`);
    console.log(`💾 Хранилище: in-memory + автосохранение в game-data.json`);
  }).on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n❌ Порт ${PORT} уже занят, старый сервер всё ещё работает.`);
      console.error('Останови его: Ctrl+C в том терминале, или выполни:');
      console.error(`lsof -ti :${PORT} | xargs kill -9`);
      console.error('Затем снова: node server.js\n');
    } else {
      console.error('❌ Ошибка запуска сервера:', err.message);
    }
    process.exit(1);
  });
}
