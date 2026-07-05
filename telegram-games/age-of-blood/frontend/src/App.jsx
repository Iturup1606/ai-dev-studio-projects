import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { getUserId, getTelegramProfile, getReferralFromStartParam, shareInviteLink } from './platform';
import BattleScene from './components/BattleScene';
import Web3TokenPanel from './components/Web3TokenPanel';
import WalletConnectChip from './components/WalletConnectChip';
import ProgressGoalsPanel from './components/ProgressGoalsPanel';
import { BattleRewardList } from './components/BattleOutcomePanel';
import PvpSeasonPanel, { PvpMatchBadge } from './components/PvpSeasonPanel';
import './components/PvpSeasonPanel.css';
import { computeProgressGoals } from './utils/progressGoals';
import TorchFlames from './components/TorchFlames';
import HomeHubAtmosphere from './components/HomeHubAtmosphere';
import SkillIcon from './components/SkillIcon';
import HeroPortrait from './components/HeroPortrait';
import NavIcon from './components/NavIcon';
import EquipSprite from './components/EquipSprite';
import { resolveBackpackItemDisplay, legacyBackpackFromItems, filterBackpackGearGrid, CHEST_META } from './utils/backpackItems';
import { api } from './utils/api.js';
import EQUIPMENT_CATALOG_LOCAL from './data/equipment.json';

// ── Портреты героев — добавляй новые по мере появления ──
import imgSvetozar        from './assets/heroes/svetozar.png';
import imgYaroslav        from './assets/heroes/yaroslav.png';
import imgBronislav     from './assets/heroes/bronislav.png';
import imgZhdan         from './assets/heroes/zhdan.png';
import imgIstoma        from './assets/heroes/istoma.png';
import imgOgneslav      from './assets/heroes/ogneslav.png';
import imgMlada         from './assets/heroes/mlada.png';
import imgZvenislava    from './assets/heroes/zvenislava.png';
import imgVseslav       from './assets/heroes/vseslav.png';
import imgLedyanayaStrazha from './assets/heroes/ledyanaya_strazha.png';
import imgSokolinyGlaz  from './assets/heroes/sokoliny_glaz.png';
import imgBurevoyVeter  from './assets/heroes/burevoy_veter.png';
import imgStrannikPustoshei from './assets/heroes/strannik_pustoshei.png';
import imgKlinokRassveta from './assets/heroes/klinok_rassveta.png';
import imgOgnennyStrazh from './assets/heroes/ognenny_strazh.png';
import imgWindSwordSaint from './assets/heroes/Wind-Sword_Saint.png';
import imgBrynhild     from './assets/heroes/Brynhild.png';
import imgFemaleGod    from './assets/heroes/Female_Martial_God.png';
import imgGodOfWar     from './assets/heroes/God__of_War.png';
import imgInferno      from './assets/heroes/Inferno_Puppeteer.png';
import imgThunderFurnace from './assets/heroes/Thunder_Furnace.png';
import imgIronArmSean  from './assets/heroes/Iron-Arm_Sean.png';
import imgWiseSage     from './assets/heroes/Wise_Sage.png';
import imgNineTailedFox from './assets/heroes/Nine-Tailed_Fox.png';
import imgDawnKnight   from './assets/heroes/Dawn_Knight.png';
import imgChaosDominator from './assets/heroes/Chaos_Dominator.png';
import imgEnchantingWitch from './assets/heroes/Enchanting_Witch.png';
import imgQueenMorgana from './assets/heroes/Queen_Morgana.png';
import imgLightOfGlory from './assets/heroes/Light_of_Glory.png';
import imgBloodBerserker  from './assets/heroes/Blood_Berserker.png';
import imgDivineGuardian  from './assets/heroes/Divine_Guardian.png';
import imgDragonLord      from './assets/heroes/Dragon_Lord.png';
import imgGuardOfUndead   from './assets/heroes/Guard_of_the_Undead.png';
import imgKingOfTheDead   from './assets/heroes/King_of_the_Dead.png';
import imgLordOfStorms    from './assets/heroes/Lord_of_Storms.png';
import imgKuznechnyGrom   from './assets/heroes/kuznechny_grom.png';
import imgFallenPrincess  from './assets/heroes/Fallen_Princess.png';
import imgMiroslava       from './assets/heroes/miroslava.png';
import imgBogYarosti      from './assets/heroes/bog_yarosti.png';
import imgTihayaSmert     from './assets/heroes/tihaya_smert.png';

const HEROES_CATALOG = [

  // ══════════════════ СИНИЕ (обычные) ══════════════════
  {
    id: 1,
    templateId: 'bronislav',
    name: 'Бронислав Щит',
    rarity: 'blue',
    class: 'танк',
    element: '⛰️', elementLabel: 'Земля',
    role: 'Танк',
    image: imgBronislav, // './assets/heroes/bronislav.png'
    stats: { str: 62, int: 30, sta: 95, agi: 38, acc: 45 },
    skills: [
      { slot: 1, icon: '🛡️', name: 'Стальной Блок',    desc: 'Поглощает следующую атаку полностью.',      unlockLevel: 1 },
      { slot: 2, icon: '⚔️', name: 'Щит Родины',        desc: '+20% к защите всего отряда на 2 хода.',     unlockLevel: 1 },
      { slot: 3, icon: '🪨', name: 'Каменная Кожа',     desc: 'Получает +50% к STA на 3 хода.',            unlockLevel: 30 },
      { slot: 4, icon: '🌋', name: 'Гнев Горы',         desc: 'Отражает 40% урона атакующему.',             unlockLevel: 40 },
    ],
  },

  {
    id: 2,
    templateId: 'zhdan',
    name: 'Ждан Лучник',
    rarity: 'blue',
    class: 'лучник',
    element: '🍃', elementLabel: 'Воздух',
    role: 'Лучник',
    image: imgZhdan,
    stats: { str: 42, int: 38, sta: 48, agi: 82, acc: 88 },
    skills: [
      { slot: 1, icon: '🏹', name: 'Меткий Выстрел',    desc: '150% урона с шансом критического попадания.',  unlockLevel: 1 },
      { slot: 2, icon: '💨', name: 'Быстрая Очередь',   desc: '3 быстрых атаки по 70% урона каждая.',         unlockLevel: 1 },
      { slot: 3, icon: '🌿', name: 'Ядовитая Стрела',   desc: 'Отравляет цель: -15% HP/ход на 3 хода.',       unlockLevel: 30 },
      { slot: 4, icon: '🌪️', name: 'Вихрь Стрел',       desc: 'АОЕ: 5 стрел по случайным врагам по 90%.',    unlockLevel: 40 },
    ],
  },

  {
    id: 3,
    templateId: 'istoma',
    name: 'Истома Целитель',
    rarity: 'blue',
    class: 'универсал',
    element: '💧', elementLabel: 'Вода',
    role: 'Поддержка',
    image: imgIstoma,
    stats: { str: 38, int: 78, sta: 60, agi: 52, acc: 55 },
    skills: [
      { slot: 1, icon: '💧', name: 'Живая Вода',        desc: 'Восстанавливает 25% HP союзника с наименьшим HP.', unlockLevel: 1 },
      { slot: 2, icon: '🔵', name: 'Ледяные Путы',      desc: 'Замораживает одного врага на 1 ход.',              unlockLevel: 1 },
      { slot: 3, icon: '🌊', name: 'Прилив Сил',        desc: '+30% к ATK всех союзников на 2 хода.',             unlockLevel: 30 },
      { slot: 4, icon: '🌀', name: 'Волна Исцеления',   desc: 'Лечит весь отряд на 20% HP.',                      unlockLevel: 40 },
    ],
  },

  // ══════════════════ ФИОЛЕТОВЫЕ (редкие) ══════════════════
  {
    id: 4,
    templateId: 'ogneslav',
    name: 'Огнеслав Всадник',
    rarity: 'purple',
    class: 'конница',
    element: '🔥', elementLabel: 'Огонь',
    role: 'Конница',
    image: imgOgneslav,
    stats: { str: 105, int: 42, sta: 78, agi: 98, acc: 72 },
    skills: [
      { slot: 1, icon: '🐎', name: 'Кавалерийский Таран', desc: 'Атакует первую линию: 180% урона + отбрасывание.', unlockLevel: 1 },
      { slot: 2, icon: '🌪️', name: 'Вихревая Атака',      desc: 'Объезжает строй, атакуя 3 цели по 120%.',          unlockLevel: 1 },
      { slot: 3, icon: '🔥', name: 'Пламенный Копьё',     desc: 'Поджигает врага: 50% доп. урона огнём 3 хода.',    unlockLevel: 30 },
      { slot: 4, icon: '👑', name: 'Маршал Бури',         desc: '+40% к скорости и ATK конницы в отряде.',          unlockLevel: 40 },
    ],
  },

  {
    id: 5,
    templateId: 'mlada',
    name: 'Млада Пламень',
    rarity: 'purple',
    class: 'маг',
    element: '🌙', elementLabel: 'Луна',
    role: 'Маг',
    image: imgMlada,
    stats: { str: 44, int: 112, sta: 58, agi: 74, acc: 86 },
    skills: [
      { slot: 1, icon: '🔮', name: 'Шаровая Молния',    desc: 'Прыгает между 3 врагами: 130% урона каждому.',  unlockLevel: 1 },
      { slot: 2, icon: '🌙', name: 'Лунная Пелена',     desc: 'Снижает INT врагов на 25% на 2 хода.',          unlockLevel: 1 },
      { slot: 3, icon: '💫', name: 'Звёздный Ливень',   desc: 'АОЕ магия: 110% по всем врагам.',               unlockLevel: 30 },
      { slot: 4, icon: '✨', name: 'Астральный Взрыв',  desc: '300% урона одной цели с отбрасыванием.',        unlockLevel: 40 },
    ],
  },

  {
    id: 6,
    templateId: 'zvenislava',
    name: 'Звенислава Стрела',
    rarity: 'purple',
    class: 'лучник',
    element: '🍃', elementLabel: 'Природа',
    role: 'Снайпер',
    image: imgZvenislava,
    stats: { str: 52, int: 60, sta: 55, agi: 108, acc: 115 },
    skills: [
      { slot: 1, icon: '🏹', name: 'Выстрел Сквозь',    desc: 'Пробивает весь ряд: 140% урона каждому врагу в линии.', unlockLevel: 1 },
      { slot: 2, icon: '🌿', name: 'Отравленный Клинок','desc': 'Яд: -20% HP в ход на 4 хода.',                        unlockLevel: 1 },
      { slot: 3, icon: '🦅', name: 'Орлиный Взор',      desc: '+50% к точности, игнорирует уклонение.',               unlockLevel: 30 },
      { slot: 4, icon: '💀', name: 'Казнь',              desc: 'Мгновенно уничтожает врага с HP ниже 20%.',             unlockLevel: 40 },
    ],
  },

  {
    id: 7,
    templateId: 'vseslav',
    name: 'Всеслав Тень',
    rarity: 'purple',
    class: 'универсал',
    element: '🌑', elementLabel: 'Тьма',
    role: 'Ассасин',
    image: imgVseslav,
    stats: { str: 88, int: 72, sta: 62, agi: 105, acc: 90 },
    skills: [
      { slot: 1, icon: '🗡️', name: 'Удар из Тени',      desc: 'Внезапная атака: 200% урона, игнорирует броню.',  unlockLevel: 1 },
      { slot: 2, icon: '🌑', name: 'Тёмный Шаг',        desc: 'Уклонение: 80% шанс избежать следующей атаки.',   unlockLevel: 1 },
      { slot: 3, icon: '💀', name: 'Отравленный Клинок', desc: 'Накладывает яд: 30% HP потери за 3 хода.',        unlockLevel: 30 },
      { slot: 4, icon: '🌀', name: 'Вихрь Теней',        desc: 'Атакует всех врагов сзади по 160%.',              unlockLevel: 40 },
    ],
  },

  // ══════════════════ ЗОЛОТЫЕ (эпические) ══════════════════
  {
    id: 8,
    templateId: 'svetozar',
    name: 'Радослава Небесная',
    rarity: 'gold',
    class: 'маг',
    element: '✨', elementLabel: 'Свет',
    role: 'Маг-Крылья',
    image: imgSvetozar,
    stats: { str: 55, int: 145, sta: 78, agi: 92, acc: 108 },
    skills: [
      { slot: 1, icon: '⚡', name: 'Удар Рассвета',      desc: 'Наносит 220% магического урона одной цели.',       unlockLevel: 1 },
      { slot: 2, icon: '🌟', name: 'Ореол Света',        desc: 'Исцеляет союзника на 30% HP и снимает дебафф.',    unlockLevel: 1 },
      { slot: 3, icon: '✨', name: 'Небесное Пламя',      desc: 'АОЕ свет: 160% по всем врагам + ослепление 1 ход.', unlockLevel: 30 },
      { slot: 4, icon: '👑', name: 'Воля Небес',          desc: 'Воскрешает союзника с 50% HP (1 раз за бой).',     unlockLevel: 40 },
    ],
  },

  {
    id: 9,
    templateId: 'yaroslav',
    name: 'Громислав Буревой',
    rarity: 'gold',
    class: 'конница',
    element: '⚡', elementLabel: 'Гроза',
    role: 'Воин-Всадник',
    image: imgYaroslav,
    stats: { str: 135, int: 57, sta: 113, agi: 129, acc: 86 },
    skills: [
      { slot: 1, icon: '🗡️', name: 'Удар Грозы',        desc: 'Молниеносный удар: 170% + оглушение 1 ход.',       unlockLevel: 1 },
      { slot: 2, icon: '💢', name: 'Боевой Клич',        desc: '+35% к ATK всего отряда на 2 хода.',               unlockLevel: 1 },
      { slot: 3, icon: '⚡', name: 'Гром и Молния',       desc: '3 удара молнии по 130% разным врагам.',            unlockLevel: 30 },
      { slot: 4, icon: '🌩️', name: 'Буря Войны',         desc: 'Отряд получает +50% ATK и двойной удар на 2 хода.', unlockLevel: 40 },
    ],
  },

  {
    id: 10,
    templateId: 'miroslava',
    name: 'Малазар Демон',
    rarity: 'gold',
    class: 'танк',
    element: '🔴', elementLabel: 'Хаос',
    role: 'Демон-Страж',
    image: imgMiroslava,
    stats: { str: 132, int: 65, sta: 148, agi: 52, acc: 60 },
    skills: [
      { slot: 1, icon: '😈', name: 'Демонический Рывок',  desc: 'Таранит всех врагов в линии: 140% урона.',           unlockLevel: 1 },
      { slot: 2, icon: '🔴', name: 'Аура Хаоса',          desc: '-20% к ATK всех врагов на 3 хода.',                  unlockLevel: 1 },
      { slot: 3, icon: '🌑', name: 'Тёмное Сердце',       desc: 'При получении урона поглощает 30% в здоровье.',      unlockLevel: 30 },
      { slot: 4, icon: '👹', name: 'Гнев Бездны',         desc: 'Ревёт — все враги пропускают 1 ход (страх).',        unlockLevel: 40 },
    ],
  },

  // ══════════════════ ЛЕГЕНДАРНЫЕ (21 герой) ══════════════════

  {
    id: 11,
    templateId: 'bog_yarosti',
    name: 'Бог Ярости Секиры',
    rarity: 'legendary',
    class: 'танк',
    role: 'Танк/Атакер',
    element: '⚡', elementLabel: 'Гроза',
    image: imgBogYarosti,
    stats: { str: 165, int: 70, sta: 158, agi: 90, acc: 80 },
    skills: [
      { slot: 1, icon: '🪓', name: 'Ярость Секиры',    desc: 'Пассивно: +20% к ATK при каждом получении урона (стак до 5 раз).',  unlockLevel: 1 },
      { slot: 2, icon: '⚡', name: 'Громовой Раскол',  desc: 'Секира раскалывает землю — АОЕ удар: 160% урона всем врагам.',       unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Гранитная Кожа',  desc: 'Снижает весь входящий урон на 35% на 3 хода.',                       unlockLevel: 30 },
      { slot: 4, icon: '🌩️', name: 'Гнев Громовержца', desc: 'Ультимейт: 400% урона одной цели + оглушение всех на 1 ход.',       unlockLevel: 40 },
    ],
  },

  {
    id: 12,
    templateId: 'gromovaya_pech',
    name: 'Громовая Печь',
    rarity: 'legendary',
    class: 'маг',
    role: 'Маг/Поддержка',
    element: '🔥', elementLabel: 'Пламя',
    image: imgThunderFurnace,
    stats: { str: 58, int: 181, sta: 110, agi: 90, acc: 121 },
    skills: [
      { slot: 1, icon: '🔥', name: 'Горнило Силы',     desc: 'Пассивно: +15% к INT всего отряда пока Печь жива.',                 unlockLevel: 1 },
      { slot: 2, icon: '🌋', name: 'Извержение',        desc: 'Выпускает поток огня — 145% урона всем врагам + поджог 2 хода.',    unlockLevel: 1 },
      { slot: 3, icon: '✨', name: 'Раскалённый Оплот', desc: 'Создаёт щит на весь отряд: поглощает 25% урона 3 хода.',            unlockLevel: 30 },
      { slot: 4, icon: '💥', name: 'Взрыв Горнила',    desc: 'Ультимейт: 350% магического урона всем + -40% к ATK врагов 2 хода.',unlockLevel: 40 },
    ],
  },

  {
    id: 13,
    templateId: 'brynhilda',
    name: 'Брюнхильда',
    rarity: 'legendary',
    class: 'конница',
    role: 'Атакер/Конница',
    element: '⚡', elementLabel: 'Молния',
    image: imgBrynhild,
    stats: { str: 158, int: 65, sta: 102, agi: 155, acc: 98 },
    skills: [
      { slot: 1, icon: '🐴', name: 'Валькирийский Натиск', desc: 'Пассивно: первая атака в бою наносит 250% урона.',              unlockLevel: 1 },
      { slot: 2, icon: '⚡', name: 'Удар Молнии',          desc: 'Стремительный рейд сквозь строй: 140% всем врагам в линии.',   unlockLevel: 1 },
      { slot: 3, icon: '🌪️', name: 'Ветер Войны',          desc: '+40% к AGI и STR отряда конницы на 3 хода.',                  unlockLevel: 30 },
      { slot: 4, icon: '🦅', name: 'Крылья Валькирии',     desc: 'Ультимейт: 500% урона одной цели, игнорирует защиту.',        unlockLevel: 40 },
    ],
  },

  {
    id: 14,
    templateId: 'boginia_voiny',
    name: 'Богиня Войны',
    rarity: 'legendary',
    class: 'маг',
    role: 'Маг/Атакер',
    element: '🌟', elementLabel: 'Свет',
    image: imgGodOfWar,
    stats: { str: 122, int: 155, sta: 88, agi: 110, acc: 120 },
    skills: [
      { slot: 1, icon: '⚔️', name: 'Клятва Победы',    desc: 'Пассивно: при убийстве врага отряд получает +10% ATK (стак).',   unlockLevel: 1 },
      { slot: 2, icon: '🌟', name: 'Божественный Меч', desc: 'Заряженный удар магией: 180% урона + снятие всех щитов.',         unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Покровительство',  desc: 'Воскрешает союзника с наименьшим HP на 30% здоровья.',           unlockLevel: 30 },
      { slot: 4, icon: '👸', name: 'Суд Богини',        desc: 'Ультимейт: 420% урона одной цели + АОЕ ослепление всех врагов.', unlockLevel: 40 },
    ],
  },

  {
    id: 15,
    templateId: 'kuklovod',
    name: 'Кукловод Бездны',
    rarity: 'legendary',
    class: 'маг',
    role: 'Маг/Контроль',
    element: '🌑', elementLabel: 'Тьма',
    image: imgInferno,
    stats: { str: 47, int: 177, sta: 76, agi: 103, acc: 156 },
    skills: [
      { slot: 1, icon: '🪆', name: 'Нити Судьбы',      desc: 'Пассивно: -10% к точности всех врагов в начале боя навсегда.',   unlockLevel: 1 },
      { slot: 2, icon: '🌑', name: 'Марионетка',        desc: 'Заставляет врага атаковать союзника 1 ход (контроль разума).',   unlockLevel: 1 },
      { slot: 3, icon: '🕷️', name: 'Паутина Хаоса',    desc: 'Замедляет всех врагов: -50% AGI на 2 хода.',                    unlockLevel: 30 },
      { slot: 4, icon: '💀', name: 'Оборвать Нити',     desc: 'Ультимейт: мгновенно уничтожает врага ниже 30% HP + 200% АОЕ.', unlockLevel: 40 },
    ],
  },

  {
    id: 16,
    templateId: 'zhelezny_shon',
    name: 'Железный Шон',
    rarity: 'legendary',
    class: 'танк',
    role: 'Танк',
    element: '⛰️', elementLabel: 'Металл',
    image: imgIronArmSean,
    stats: { str: 129, int: 73, sta: 235, agi: 50, acc: 73 },
    skills: [
      { slot: 1, icon: '🦾', name: 'Железный Кулак',   desc: 'Пассивно: каждые 3 удара по Шону он отражает 50% урона обратно.', unlockLevel: 1 },
      { slot: 2, icon: '🛡️', name: 'Стена из Стали',   desc: 'Притягивает все атаки на себя на 2 хода (таунт).',               unlockLevel: 1 },
      { slot: 3, icon: '⛓️', name: 'Железные Цепи',    desc: 'Обездвиживает 2 случайных врагов на 2 хода.',                    unlockLevel: 30 },
      { slot: 4, icon: '🌋', name: 'Несокрушимый',      desc: 'Ультимейт: 3 хода неуязвимости + восстанавливает 40% своего HP.', unlockLevel: 40 },
    ],
  },

  {
    id: 17,
    templateId: 'mudry_mag',
    name: 'Мудрый Маг',
    rarity: 'legendary',
    class: 'маг',
    role: 'Маг/Поддержка',
    element: '✨', elementLabel: 'Аркана',
    image: imgWiseSage,
    stats: { str: 53, int: 187, sta: 99, agi: 94, acc: 127 },
    skills: [
      { slot: 1, icon: '📖', name: 'Тайные Знания',     desc: 'Пассивно: +20% к INT и ACC всего отряда.',                       unlockLevel: 1 },
      { slot: 2, icon: '✨', name: 'Аркановый Залп',    desc: 'Магический шторм: 130% урона всем врагам + -25% к INT врагов.',  unlockLevel: 1 },
      { slot: 3, icon: '🌀', name: 'Волшебный Щит',     desc: 'Накрывает отряд щитом: иммунитет к дебаффам 2 хода.',            unlockLevel: 30 },
      { slot: 4, icon: '💫', name: 'Откровение Мудрости', desc: 'Ультимейт: 380% урона + сбрасывает все баффы врагов.',         unlockLevel: 40 },
    ],
  },

  {
    id: 18,
    templateId: 'devyatihvostaya',
    name: 'Девятихвостая Лиса',
    rarity: 'legendary',
    class: 'маг',
    role: 'Поддержка/Маг',
    element: '🌙', elementLabel: 'Луна',
    image: imgNineTailedFox,
    stats: { str: 57, int: 156, sta: 83, agi: 138, acc: 125 },
    skills: [
      { slot: 1, icon: '🦊', name: 'Лисья Магия',       desc: 'Пассивно: каждый ход исцеляет союзника с наим. HP на 8%.',       unlockLevel: 1 },
      { slot: 2, icon: '🌕', name: 'Лунный Обман',       desc: 'Создаёт иллюзии: враги промахиваются с шансом 40% на 2 хода.',  unlockLevel: 1 },
      { slot: 3, icon: '💜', name: 'Чары Лисы',          desc: 'Очаровывает сильнейшего врага: он пропускает ход и теряет 20% HP.', unlockLevel: 30 },
      { slot: 4, icon: '🌙', name: 'Девять Хвостов',     desc: 'Ультимейт: 9 ударов по 60% по случайным целям + лечение отряда 20%.', unlockLevel: 40 },
    ],
  },

  {
    id: 19,
    templateId: 'rytsar_zari',
    name: 'Рыцарь Зари',
    rarity: 'legendary',
    class: 'танк',
    role: 'Танк/Атакер',
    element: '☀️', elementLabel: 'Рассвет',
    image: imgDawnKnight,
    stats: { str: 143, int: 79, sta: 165, agi: 90, acc: 83 },
    skills: [
      { slot: 1, icon: '☀️', name: 'Доспехи Рассвета',  desc: 'Пассивно: +25% к защите в начале каждого хода.',                unlockLevel: 1 },
      { slot: 2, icon: '⚔️', name: 'Рассветный Удар',   desc: 'АОЕ атака светом: 150% урона всем врагам + снятие невидимости.', unlockLevel: 1 },
      { slot: 3, icon: '🌅', name: 'Свет Исцеления',    desc: 'Восстанавливает 20% HP всему отряду.',                           unlockLevel: 30 },
      { slot: 4, icon: '🌞', name: 'Восход Победы',      desc: 'Ультимейт: 450% урона + весь отряд получает иммунитет к смерти 1 ход.', unlockLevel: 40 },
    ],
  },

  {
    id: 20,
    templateId: 'povelitel_haosa',
    name: 'Повелитель Хаоса',
    rarity: 'legendary',
    class: 'маг',
    role: 'Маг/Универсал',
    element: '🔴', elementLabel: 'Хаос',
    image: imgChaosDominator,
    stats: { str: 90, int: 172, sta: 95, agi: 98, acc: 112 },
    skills: [
      { slot: 1, icon: '🔴', name: 'Аура Хаоса',        desc: 'Пассивно: каждые 2 хода случайный враг получает -30% к ATK.',   unlockLevel: 1 },
      { slot: 2, icon: '💥', name: 'Вихрь Хаоса',       desc: 'Случайный урон от 100% до 300% по одной цели (непредсказуем).', unlockLevel: 1 },
      { slot: 3, icon: '🌀', name: 'Разрыв Реальности', desc: 'Все враги получают случайный дебафф на 3 хода.',                unlockLevel: 30 },
      { slot: 4, icon: '🌌', name: 'Конец Порядка',      desc: 'Ультимейт: 600% урона по случайной цели. Шанс мгновенной гибели 20%.', unlockLevel: 40 },
    ],
  },

  {
    id: 21,
    templateId: 'vedma_char',
    name: 'Ведьма Чар',
    rarity: 'legendary',
    class: 'маг',
    role: 'Маг/Дебафф',
    element: '💜', elementLabel: 'Яд',
    image: imgEnchantingWitch,
    stats: { str: 43, int: 166, sta: 70, agi: 121, acc: 159 },
    skills: [
      { slot: 1, icon: '🍄', name: 'Зелье Слабости',    desc: 'Пассивно: атаки Ведьмы накладывают яд (-15% HP за ход, 3 хода).', unlockLevel: 1 },
      { slot: 2, icon: '💜', name: 'Проклятие Чар',      desc: 'АОЕ: -30% к INT и ACC всех врагов на 2 хода.',                  unlockLevel: 1 },
      { slot: 3, icon: '🕸️', name: 'Сглаз',             desc: 'Накладывает на врага проклятие: 50% шанс промаха 3 хода.',       unlockLevel: 30 },
      { slot: 4, icon: '💀', name: 'Зелье Смерти',       desc: 'Ультимейт: 350% урона + яд удваивает весь урон цели 2 хода.',   unlockLevel: 40 },
    ],
  },

  {
    id: 22,
    templateId: 'svet_slavy',
    name: 'Свет Славы',
    rarity: 'legendary',
    class: 'танк',
    role: 'Танк/Хилер',
    element: '✨', elementLabel: 'Свет',
    image: imgLightOfGlory,
    stats: { str: 88, int: 128, sta: 180, agi: 70, acc: 94 },
    skills: [
      { slot: 1, icon: '🌟', name: 'Ореол Защиты',      desc: 'Пассивно: союзники рядом с ним получают +20% к STA.',            unlockLevel: 1 },
      { slot: 2, icon: '☀️', name: 'Луч Света',          desc: 'Исцеляет двух союзников с наим. HP на 25% каждого.',            unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Стена Света',        desc: 'Создаёт барьер на весь отряд: +50% к защите на 2 хода.',        unlockLevel: 30 },
      { slot: 4, icon: '👼', name: 'Слава Небес',         desc: 'Ультимейт: восстанавливает 40% HP всему отряду + воскрешает 1 героя.', unlockLevel: 40 },
    ],
  },

  {
    id: 23,
    templateId: 'koroleva_morgana',
    name: 'Королева Моргана',
    rarity: 'legendary',
    class: 'маг',
    role: 'Маг/Танк',
    element: '🌑', elementLabel: 'Тьма',
    image: imgQueenMorgana,
    stats: { str: 80, int: 162, sta: 144, agi: 74, acc: 101 },
    skills: [
      { slot: 1, icon: '👑', name: 'Власть Королевы',   desc: 'Пассивно: +25% к INT и +15% к STA — постоянный бафф.',           unlockLevel: 1 },
      { slot: 2, icon: '🌑', name: 'Тёмный Приговор',   desc: 'АОЕ проклятие: 140% урона всем + -20% к защите врагов 2 хода.', unlockLevel: 1 },
      { slot: 3, icon: '🗡️', name: 'Тронный Щит',       desc: 'При HP ниже 40% активирует щит на 30% от макс. HP.',             unlockLevel: 30 },
      { slot: 4, icon: '🌌', name: 'Ночь Морганы',       desc: 'Ультимейт: погружает всех врагов во тьму — 400% урона + слепота 2 хода.', unlockLevel: 40 },
    ],
  },

  {
    id: 24,
    templateId: 'prizrachny_klinok',
    name: 'Призрачный Клинок',
    rarity: 'legendary',
    class: 'ассасин',
    role: 'Ассасин/Атакер',
    element: '🌑', elementLabel: 'Тень',
    image: imgWindSwordSaint,
    stats: { str: 158, int: 72, sta: 68, agi: 170, acc: 145 },
    skills: [
      { slot: 1, icon: '👻', name: 'Шаг в Пустоту',       desc: 'Пассивно: 30% шанс уклониться от любой атаки, при удачном уклонении на 1 ход становится неуязвим.', unlockLevel: 1 },
      { slot: 2, icon: '🌪️', name: 'Клинок Тысячи Теней', desc: 'Рассекает всех врагов серией призрачных ударов: 140% урона каждому, игнорирует часть брони.',      unlockLevel: 1 },
      { slot: 3, icon: '🌑', name: 'Слияние с Тьмой',      desc: 'Растворяется во тьме: восстанавливает 22% HP себе и ближайшему союзнику, 1 ход невидимости.',      unlockLevel: 30 },
      { slot: 4, icon: '💀', name: 'Приговор Пустоты',      desc: 'Ультимейт: разрыв грани миров — 260% урона, мгновенная казнь цели ниже 35% HP.',                  unlockLevel: 40 },
    ],
  },

  {
    id: 25,
    templateId: 'hranitel_bezdny',
    name: 'Хранитель Бездны',
    rarity: 'legendary',
    class: 'танк',
    role: 'Танк/Поддержка',
    element: '🌑', elementLabel: 'Бездна',
    image: imgGuardOfUndead,
    stats: { str: 92, int: 127, sta: 202, agi: 55, acc: 83 },
    skills: [
      { slot: 1, icon: '🌀', name: 'Врата Бездны',       desc: 'Пассивно: поглощает 20% любого урона по союзникам на себя.',    unlockLevel: 1 },
      { slot: 2, icon: '⛓️', name: 'Цепи Бездны',        desc: 'Обездвиживает сильнейшего врага на 2 хода.',                   unlockLevel: 1 },
      { slot: 3, icon: '🌑', name: 'Поглощение',          desc: 'Восстанавливает 25% HP от нанесённого урона за 2 хода.',       unlockLevel: 30 },
      { slot: 4, icon: '💀', name: 'Засасывание в Бездну', desc: 'Ультимейт: поглощает всех врагов — 300% АОЕ + неуязвимость 1 ход.', unlockLevel: 40 },
    ],
  },

  {
    id: 26,
    templateId: 'povelitel_drakonov',
    name: 'Повелитель Драконов',
    rarity: 'legendary',
    class: 'конница',
    role: 'Маг/Конница',
    element: '🔥', elementLabel: 'Дракон',
    image: imgDragonLord,
    stats: { str: 130, int: 152, sta: 90, agi: 135, acc: 110 },
    skills: [
      { slot: 1, icon: '🐉', name: 'Зов Дракона',        desc: 'Пассивно: в начале боя вызывает дракона — +20% к ATK отряда.', unlockLevel: 1 },
      { slot: 2, icon: '🔥', name: 'Дыхание Огня',        desc: 'Огненный поток: 170% урона всем врагам + поджог 3 хода.',     unlockLevel: 1 },
      { slot: 3, icon: '🌋', name: 'Чешуя Дракона',       desc: 'Накрывает отряд чешуёй: -40% к входящему урону на 2 хода.',   unlockLevel: 30 },
      { slot: 4, icon: '💥', name: 'Ярость Дракона',       desc: 'Ультимейт: дракон атакует всех — 550% АОЕ + сжигает 20% HP.', unlockLevel: 40 },
    ],
  },

  {
    id: 27,
    templateId: 'bozhestvenny_strazh',
    name: 'Божественный Страж',
    rarity: 'legendary',
    class: 'танк',
    role: 'Танк/Хилер',
    element: '✨', elementLabel: 'Свет',
    image: imgDivineGuardian,
    stats: { str: 94, int: 138, sta: 183, agi: 58, acc: 87 },
    skills: [
      { slot: 1, icon: '✝️', name: 'Божественная Аура',  desc: 'Пассивно: союзники рядом восстанавливают 5% HP каждый ход.',    unlockLevel: 1 },
      { slot: 2, icon: '🛡️', name: 'Щит Веры',           desc: 'Блокирует следующую смертельную атаку по любому союзнику.',      unlockLevel: 1 },
      { slot: 3, icon: '💫', name: 'Благословение',       desc: 'Восстанавливает 30% HP + снимает все негативные эффекты отряда.', unlockLevel: 30 },
      { slot: 4, icon: '👼', name: 'Суд Небес',           desc: 'Ультимейт: 300% света АОЕ + весь отряд получает 100% HP восстановление.', unlockLevel: 40 },
    ],
  },

  {
    id: 28,
    templateId: 'pavshaya_princessa',
    name: 'Падшая Принцесса',
    rarity: 'legendary',
    class: 'маг',
    role: 'Маг/Поддержка',
    element: '🌙', elementLabel: 'Звёзды',
    image: imgFallenPrincess,
    stats: { str: 55, int: 173, sta: 89, agi: 115, acc: 128 },
    skills: [
      { slot: 1, icon: '🌙', name: 'Звёздная Пыль',      desc: 'Пассивно: атаки создают стаки звёздной пыли; на 5 стаках — дополнительная атака 100%.', unlockLevel: 1 },
      { slot: 2, icon: '💫', name: 'Падающие Звёзды',    desc: 'Метеоритный дождь: 145% урона всем врагам + замедление -30% AGI.', unlockLevel: 1 },
      { slot: 3, icon: '🌌', name: 'Небесная Милость',   desc: 'Воскрешает пешего союзника с 50% HP и полными баффами.',          unlockLevel: 30 },
      { slot: 4, icon: '👸', name: 'Ночь Принцессы',      desc: 'Ультимейт: 480% урона главному врагу + 150% АОЕ по остальным.',  unlockLevel: 40 },
    ],
  },

  {
    id: 29,
    templateId: 'krovavyy_berserk',
    name: 'Кровавый Берсерк',
    rarity: 'legendary',
    class: 'атакер',
    role: 'Атакер/Танк',
    element: '🔴', elementLabel: 'Кровь',
    image: imgBloodBerserker,
    stats: { str: 175, int: 48, sta: 145, agi: 120, acc: 75 },
    skills: [
      { slot: 1, icon: '💢', name: 'Берсеркерская Ярость', desc: 'Пассивно: при HP ниже 50% ATK удваивается.',                  unlockLevel: 1 },
      { slot: 2, icon: '🔴', name: 'Кровавый Вихрь',       desc: 'Атакует всех врагов трижды — 100% урона за удар.',            unlockLevel: 1 },
      { slot: 3, icon: '🩸', name: 'Кровавая Жажда',       desc: 'Восстанавливает 20% HP от нанесённого урона на 3 хода.',      unlockLevel: 30 },
      { slot: 4, icon: '💀', name: 'Последняя Ярость',      desc: 'Ультимейт: 700% урона одной цели. Сам получает 30% потери HP.', unlockLevel: 40 },
    ],
  },

  {
    id: 30,
    templateId: 'korol_mertvyh',
    name: 'Король Мёртвых',
    rarity: 'legendary',
    class: 'маг',
    role: 'Маг/Контроль',
    element: '💀', elementLabel: 'Смерть',
    image: imgKingOfTheDead,
    stats: { str: 60, int: 178, sta: 85, agi: 88, acc: 150 },
    skills: [
      { slot: 1, icon: '💀', name: 'Армия Мертвецов',    desc: 'Пассивно: каждый павший враг на 5% усиливает атаку навсегда.',  unlockLevel: 1 },
      { slot: 2, icon: '🦴', name: 'Волна Смерти',        desc: 'Некромантская волна: 160% урона всем + -30% к STA врагов 2 хода.', unlockLevel: 1 },
      { slot: 3, icon: '🌑', name: 'Некромантия',         desc: 'Поднимает павшего союзника как нежить с 60% HP на 2 хода.',    unlockLevel: 30 },
      { slot: 4, icon: '☠️', name: 'Конец Эпохи',         desc: 'Ультимейт: 500% урона всем врагам + блокирует все исцеления на 2 хода.', unlockLevel: 40 },
    ],
  },

  {
    id: 31,
    templateId: 'vladyka_shtormov',
    name: 'Владыка Штормов',
    rarity: 'legendary',
    class: 'конница',
    role: 'Маг/Конница',
    element: '⚡', elementLabel: 'Шторм',
    image: imgLordOfStorms,
    stats: { str: 115, int: 162, sta: 88, agi: 148, acc: 118 },
    skills: [
      { slot: 1, icon: '⛈️', name: 'Аура Шторма',         desc: 'Пассивно: каждый ход враги получают урон молнией 8% от INT.', unlockLevel: 1 },
      { slot: 2, icon: '🌪️', name: 'Торнадо',              desc: 'Ураган сметает всех врагов: 150% урона + отбрасывание назад.', unlockLevel: 1 },
      { slot: 3, icon: '⚡', name: 'Цепная Молния',         desc: 'Молния прыгает между всеми врагами: 120% каждому.',           unlockLevel: 30 },
      { slot: 4, icon: '🌩️', name: 'Конец Света',           desc: 'Ультимейт: шторм уничтожает всё — 450% АОЕ + оглушение 2 хода.', unlockLevel: 40 },
    ],
  },

  {
    id: 32,
    templateId: 'kuznechny_grom',
    name: 'Кузнечный Гром',
    rarity: 'gold',
    class: 'танк',
    element: '🔥', elementLabel: 'Огонь',
    role: 'Страж-Кузнец',
    image: imgKuznechnyGrom,
    stats: { str: 91, int: 46, sta: 200, agi: 68, acc: 74 },
    skills: [
      { slot: 1, icon: '🔨', name: 'Молот Кузни', desc: 'Удар молотом: 160% урона одной цели.', unlockLevel: 1 },
      { slot: 2, icon: '🛡️', name: 'Наковальня Щита', desc: '+30% защиты отряда на 2 хода.', unlockLevel: 1 },
      { slot: 3, icon: '🔥', name: 'Раскалённый Панцирь', desc: 'Раскалённая броня снижает входящий урон на 25% на 2 хода.', unlockLevel: 30 },
      { slot: 4, icon: '⚒️', name: 'Гнев Кузнеца', desc: 'Мощный удар молотом по всем врагам: 90% каждому + оглушение.', unlockLevel: 40 }
    ],
  },

  {
    id: 33,
    templateId: 'ledyanaya_strazha',
    name: 'Ледяная Стража',
    rarity: 'gold',
    class: 'маг',
    element: '❄️', elementLabel: 'Лёд',
    role: 'Ледяная Волшебница',
    image: imgLedyanayaStrazha,
    stats: { str: 46, int: 194, sta: 80, agi: 80, acc: 91 },
    skills: [
      { slot: 1, icon: '❄️', name: 'Ледяной Укол', desc: 'Ледяной снаряд: 165% урона + замедление.', unlockLevel: 1 },
      { slot: 2, icon: '🧊', name: 'Морозная Пелена', desc: 'Ледяной покров: -20% скорости всем врагам на 2 хода.', unlockLevel: 1 },
      { slot: 3, icon: '🌨️', name: 'Вьюга', desc: 'Метель по всем врагам: 85% каждому.', unlockLevel: 30 },
      { slot: 4, icon: '⛄', name: 'Вечная Мерзлота', desc: 'Заморозка: враг пропускает следующий ход.', unlockLevel: 40 }
    ],
  },

  {
    id: 34,
    templateId: 'sokoliny_glaz',
    name: 'Соколиный Глаз',
    rarity: 'gold',
    class: 'лучник',
    element: '🌪️', elementLabel: 'Ветер',
    role: 'Лучник-Охотник',
    image: imgSokolinyGlaz,
    stats: { str: 57, int: 68, sta: 80, agi: 148, acc: 148 },
    skills: [
      { slot: 1, icon: '🏹', name: 'Соколиный Взор', desc: 'Точный выстрел: 175% урона по одной цели.', unlockLevel: 1 },
      { slot: 2, icon: '🦅', name: 'Пикирующий Удар', desc: 'Пикирующая атака сверху: 150% + игнор защиты.', unlockLevel: 1 },
      { slot: 3, icon: '💨', name: 'Ветер Охоты', desc: 'Ветер ускоряет: +25% скорости отряду.', unlockLevel: 30 },
      { slot: 4, icon: '🎯', name: 'Смертельная Точность', desc: 'Три выстрела подряд по разным врагам, 120% каждый.', unlockLevel: 40 }
    ],
  },

  {
    id: 35,
    templateId: 'burevoy_veter',
    name: 'Буревой Ветер',
    rarity: 'gold',
    class: 'конница',
    element: '⚡', elementLabel: 'Гроза',
    role: 'Всадник Бури',
    image: imgBurevoyVeter,
    stats: { str: 137, int: 57, sta: 91, agi: 137, acc: 80 },
    skills: [
      { slot: 1, icon: '🐎', name: 'Штормовой Разгон', desc: 'Разгон конницы: 170% урона + сбивает с ног.', unlockLevel: 1 },
      { slot: 2, icon: '🌬️', name: 'Порыв Бури', desc: 'Порыв ветра отталкивает врага, пропуская его ход.', unlockLevel: 1 },
      { slot: 3, icon: '⚡', name: 'Молниеносный Наскок', desc: 'Молниеносный наскок бьёт первым в любом раунде.', unlockLevel: 30 },
      { slot: 4, icon: '🌀', name: 'Вихрь Ветров', desc: 'Вихрь наносит урон всем врагам: 100% каждому.', unlockLevel: 40 }
    ],
  },

  {
    id: 36,
    templateId: 'tihaya_smert',
    name: 'Тихая Смерть',
    rarity: 'gold',
    class: 'ассасин',
    element: '🌑', elementLabel: 'Тьма',
    role: 'Тень-Убийца',
    image: imgTihayaSmert,
    stats: { str: 125, int: 57, sta: 74, agi: 125, acc: 120 },
    skills: [
      { slot: 1, icon: '🗡️', name: 'Безмолвный Клинок', desc: 'Скрытный удар: 180% урона, +50% крит шанс.', unlockLevel: 1 },
      { slot: 2, icon: '🌑', name: 'Шаг во Тьме', desc: 'Растворяется в тени на 1 ход, уклонение 100%.', unlockLevel: 1 },
      { slot: 3, icon: '💀', name: 'Смертельный Укол', desc: 'Добивающий укол по врагу с наименьшим HP: 220%.', unlockLevel: 30 },
      { slot: 4, icon: '⚰️', name: 'Тихая Жатва', desc: 'Мгновенно устраняет самого слабого врага.', unlockLevel: 40 }
    ],
  },

  {
    id: 37,
    templateId: 'strannik_pustoshei',
    name: 'Странник Пустошей',
    rarity: 'gold',
    class: 'универсал',
    element: '🏜️', elementLabel: 'Пустошь',
    role: 'Странствующий Воин',
    image: imgStrannikPustoshei,
    stats: { str: 97, int: 97, sta: 97, agi: 97, acc: 97 },
    skills: [
      { slot: 1, icon: '🥾', name: 'Шаг Странника', desc: 'Универсальный удар: 160% урона.', unlockLevel: 1 },
      { slot: 2, icon: '🌵', name: 'Дух Пустоши', desc: 'Стойкость к урону: -15% получаемого урона на 2 хода.', unlockLevel: 1 },
      { slot: 3, icon: '☀️', name: 'Стойкость Пустыни', desc: 'Восстанавливает 10% HP себе и союзнику рядом.', unlockLevel: 30 },
      { slot: 4, icon: '🧭', name: 'Зов Странствий', desc: 'Наносит урон и лечит союзника одновременно.', unlockLevel: 40 }
    ],
  },

  {
    id: 38,
    templateId: 'klinok_rassveta',
    name: 'Клинок Рассвета',
    rarity: 'gold',
    class: 'атакер',
    element: '☀️', elementLabel: 'Рассвет',
    role: 'Мечник Зари',
    image: imgKlinokRassveta,
    stats: { str: 160, int: 46, sta: 103, agi: 91, acc: 68 },
    skills: [
      { slot: 1, icon: '⚔️', name: 'Рассветный Разруб', desc: 'Разруб рассвета: 175% урона.', unlockLevel: 1 },
      { slot: 2, icon: '🌅', name: 'Первый Луч', desc: 'Первый луч солнца ослепляет врага: -20% точности.', unlockLevel: 1 },
      { slot: 3, icon: '🔥', name: 'Пламя Зари', desc: 'Пламя зари наносит урон по времени 3 хода подряд.', unlockLevel: 30 },
      { slot: 4, icon: '☀️', name: 'Клинок Солнца', desc: 'Мощный удар клинка: 200% + бонус от солнца.', unlockLevel: 40 }
    ],
  },

  {
    id: 39,
    templateId: 'ognenny_strazh',
    name: 'Огненный Страж',
    rarity: 'gold',
    class: 'танк',
    element: '🔥', elementLabel: 'Пламя',
    role: 'Огненный Страж',
    image: imgOgnennyStrazh,
    stats: { str: 103, int: 57, sta: 194, agi: 51, acc: 63 },
    skills: [
      { slot: 1, icon: '🔥', name: 'Пылающий Щит', desc: 'Огненный щит блокирует часть урона.', unlockLevel: 1 },
      { slot: 2, icon: '🌋', name: 'Огненная Стена', desc: 'Стена огня наносит урон атакующим его.', unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Несгораемый Панцирь', desc: 'Несгораемая броня: иммунитет к крит-урону на 2 хода.', unlockLevel: 30 },
      { slot: 4, icon: '☄️', name: 'Огненный Гнев', desc: 'Огненный взрыв по всем врагам: 95% каждому.', unlockLevel: 40 }
    ],
  },

  {
    id: 40,
    templateId: 'boginya_boya',
    name: 'Богиня Боя',
    rarity: 'legendary',
    class: 'атакер',
    element: '🔥', elementLabel: 'Пламя',
    role: 'Воительница',
    image: imgFemaleGod,
    stats: { str: 168, int: 72, sta: 98, agi: 125, acc: 95 },
    skills: [
      { slot: 1, icon: '👊', name: 'Кулак Богини',     desc: 'Пассивно: +15% к ATK за каждого поверженного врага.', unlockLevel: 1 },
      { slot: 2, icon: '🔥', name: 'Пламенный Удар',   desc: 'Удар огнём: 190% урона + поджог 2 хода.',            unlockLevel: 1 },
      { slot: 3, icon: '💥', name: 'Ярость Воина',     desc: '+35% к STR и AGI отряда на 3 хода.',               unlockLevel: 30 },
      { slot: 4, icon: '🌋', name: 'Божественный Гнев', desc: 'Ультимейт: 520% урона одной цели + АОЕ 120%.',     unlockLevel: 40 },
    ],
  },
];

// ── Быстрый поиск по templateId (используется в HeroCard и HeroesTab)
// Портреты без фона для боя — assets/heroes/battle/
// Боевые стойки (профиль, атака) — assets/heroes/battle-stance/
const BATTLE_PORTRAITS = import.meta.glob('./assets/heroes/battle/*.png', { eager: true, import: 'default' });
const BATTLE_STANCES = import.meta.glob('./assets/heroes/battle-stance/*.png', { eager: true, import: 'default' });

function getBattlePortrait(templateId) {
  if (!templateId) return null;
  return BATTLE_PORTRAITS[`./assets/heroes/battle/${templateId}.png`] || null;
}
function getBattleStance(templateId) {
  if (!templateId) return null;
  return BATTLE_STANCES[`./assets/heroes/battle-stance/${templateId}.png`] || null;
}

const HERO_LOCAL = Object.fromEntries(
  HEROES_CATALOG.map(h => [
    h.templateId,
    {
      portrait:       h.image,
      battlePortrait: getBattlePortrait(h.templateId),
      battleStance:   getBattleStance(h.templateId),
      element:      h.element,
      elementLabel: h.elementLabel,
      role:         h.role,
      rarity:       h.rarity,
      class:        h.class,
      baseStats:    h.stats,
      skills:       h.skills,
    },
  ])
);

// ЗАМЕНИ на юзернейм своего бота в BotFather (без @), нужно для кнопки "Пригласи друга"
const TELEGRAM_BOT_USERNAME = 'your_bot_username';

function fmt(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'М';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'К';
  return Math.floor(n).toString();
}

function normalizeAppError(e) {
  const meta = e?.meta;
  if (meta?.action === 'castle_upgrade' || meta?.needCastleLevel) {
    return { message: e.message, action: 'castle_upgrade', needCastleLevel: meta.needCastleLevel };
  }
  return e?.message || 'Ошибка';
}

const CASTLE_UPGRADE_BASE = 10000;
const CASTLE_UPGRADE_GROWTH = 2.5;
function castleUpgradeCostDisplay(level) {
  return Math.round(CASTLE_UPGRADE_BASE * Math.pow(CASTLE_UPGRADE_GROWTH, (level || 1) - 1) / 1000) * 1000;
}

const BUILDING_UPGRADE_BASE = 2500;
const BUILDING_UPGRADE_GROWTH = 2;
function buildingUpgradeCostDisplay(level) {
  return Math.round(BUILDING_UPGRADE_BASE * Math.pow(BUILDING_UPGRADE_GROWTH, level || 1) / 500) * 500;
}

const SPENDABLE_RESOURCE_LABELS = {
  gold: 'золота', wood: 'дерева', stone: 'камня', crystals: 'алмазов', iron: 'железа',
};
function findMissingSpendableResource(resources, cost) {
  for (const [k, need] of Object.entries(cost || {})) {
    const have = resources?.[k] || 0;
    if (have < need) return { key: k, need, have };
  }
  return null;
}
function insufficientResourcesMessage(resources, cost) {
  const miss = findMissingSpendableResource(resources, cost);
  if (!miss) return 'Недостаточно ресурсов';
  const label = SPENDABLE_RESOURCE_LABELS[miss.key] || miss.key;
  return `Недостаточно ${label} (нужно ${miss.need}, есть ${Math.floor(miss.have)})`;
}

function requiredCastleLevelForBuilding(buildingLevel) {
  return Math.ceil((buildingLevel + 1) / 4);
}
function requiredCastleLevelForDisplaySlot(slotIndex) {
  return Math.ceil((slotIndex + 1) / 2);
}

const EQUIP_IMG_VER = '5'; // bump when equipment icons are regenerated

function equipImageSrc(recipe) {
  const base = recipe.image || `/images/equipment/${recipe.id}.png`;
  return `${base}?v=${EQUIP_IMG_VER}`;
}

function StarRow({ stars, maxStars }) {
  const goldFilled = Math.min(stars, 5);
  const canBlue    = maxStars > 5;
  const blueFilled = Math.max(0, stars - 5);
  return (
    <div className="star-row-wrap">
      <div className="star-row">
        {[1,2,3,4,5].map(i => (
          <span key={i} className={`star ${i<=goldFilled?'star-filled':'star-empty'}`}>★</span>
        ))}
      </div>
      {canBlue && (
        <div className="star-row star-row-blue">
          {[1,2,3,4,5].map(i => (
            <span key={i} className={`star star-blue ${i<=blueFilled?'star-filled':'star-empty'}`}>★</span>
          ))}
        </div>
      )}
    </div>
  );
}

function HeroCard({ hero, onClick, selected, compact, codex, picker }) {
  const local = HERO_LOCAL[hero.templateId] || {};
  const portrait = local.portrait || null;
  const rarity = local.rarity || (hero.maxStars > 5 ? 'epic' : 'blue');
  const skills = local.skills || hero.skills || [];

  return (
    <div
      className={[
        'hero-card',
        `hero-card-${rarity}`,
        compact ? 'hero-card--compact' : '',
        picker ? 'hero-card--picker' : '',
        codex ? 'hero-card--codex' : '',
        selected ? 'hero-card-selected' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => onClick && onClick(hero)}
    >
      {/* Портрет */}
      <div className="hero-card-img">
        {portrait ? (
          <img src={portrait} alt={hero.name} />
        ) : (
          <img
            src={hero.image}
            alt={hero.name}
            onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
          />
        )}
        {/* Элемент стихии */}
        {local.element && (
          <span className="hero-card-element" title={local.elementLabel}>{local.element}</span>
        )}
        {/* Уровень */}
        <span className="hero-level-badge">Ур.{hero.level}</span>
      </div>

      {/* Имя */}
      <div className="hero-card-name">{hero.name}</div>

      {/* Роль */}
      {local.role && <div className="hero-card-role">{local.role}</div>}

      {/* Звёзды */}
      {!picker && <StarRow stars={hero.stars} maxStars={hero.maxStars} />}

      {/* Иконки скиллов */}
      {!compact && !codex && (
      <div className="hero-card-skills">
        {skills.map(s => {
          const locked = hero.level < s.unlockLevel;
          return (
            <SkillIcon
              key={s.slot}
              skill={s}
              locked={locked}
              size="xs"
              className="hero-card-skills__icon"
            />
          );
        })}
      </div>
      )}
    </div>
  );
}

function ModalSheet({ title, icon, onClose, children }) {
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-header">
          {icon && <span className="sheet-icon">{icon}</span>}
          <h3>{title}</h3>
        </div>
        {children}
        <button className="btn btn-ghost" onClick={onClose}>Закрыть</button>
      </div>
    </div>
  );
}

// ---------- Парящие частицы для атмосферы экрана (пыль / искры / магические искорки) ----------
function Embers({ variant = 'dust', count = 14 }) {
  const particles = useMemo(() => Array.from({ length: count }, (_, i) => ({
    id: i,
    left: Math.random() * 100,
    delay: Math.random() * 8,
    duration: 6 + Math.random() * 7,
    size: 2 + Math.random() * 3,
    drift: Math.round(Math.random() * 50 - 25),
  })), [count]);

  return (
    <div className={`embers embers-${variant}`} aria-hidden="true">
      {particles.map(p => (
        <span
          key={p.id}
          className="ember-particle"
          style={{
            left: `${p.left}%`,
            width: `${p.size}px`,
            height: `${p.size}px`,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            '--drift': `${p.drift}px`,
          }}
        />
      ))}
    </div>
  );
}

// ---------- Какая атмосфера у какого экрана ----------
const TAB_ICONS = {
  castle: '/images/ui/hub/hub-castle.png',
  altar: '/images/ui/castle/castle-altar.png',
  battle: '/images/ui/hub/hub-arena.png',
  tower: '/images/ui/battle/tab-floors.png',
  mines: '/images/ui/nav/nav-map.png',
  shop: '/images/ui/nav/nav-chest.png',
  profile: '/images/ui/nav/nav-rating.png',
  rating: '/images/ui/nav/nav-rating.png',
  guild: '/images/ui/nav/nav-alliance.png',
  events: '/images/ui/nav/nav-events.png',
  forge: '/images/ui/castle/castle-forge.png',
  heroes: '/images/ui/nav/nav-heroes.png',
  monsters: '/images/ui/battle/tab-monsters.png',
  upgrades: '/images/ui/castle/castle-upgrades.png',
  display: '/images/ui/castle/castle-display.png',
  institute: '/images/ui/castle/castle-institute.png',
};

const CASTLE_ROOMS = [
  { key: 'upgrades', label: 'Улучшения', img: '/images/ui/castle/castle-upgrades.png', bg: '/images/backgrounds/upgrades-war-room-bg.png' },
  { key: 'display', label: 'Витрина', img: '/images/ui/castle/castle-display.png', bg: '/images/backgrounds/display-throne-room-bg.png' },
  { key: 'institute', label: 'Институт', img: '/images/ui/castle/castle-institute.png', bg: '/images/backgrounds/institute-library-bg.png' },
  { key: 'altar', label: 'Алтарь', img: '/images/ui/castle/castle-altar.png', bg: '/images/backgrounds/altar-summoning-bg.png' },
  { key: 'forge', label: 'Кузница', img: '/images/ui/castle/castle-forge.png', bg: '/images/backgrounds/forge-room-bg-v2.png' },
  { key: 'shop', label: 'Магазин', img: '/images/ui/nav/nav-chest.png', navigate: 'shop' },
];

const SCENE_META = {
  home:    { variant: 'dust',  count: 12 },
  castle:  { variant: 'dust',  count: 14 },
  altar:   { variant: 'mote',  count: 18 },
  heroes:  { variant: 'dust',  count: 10 },
  battle:  { variant: 'ember', count: 16 },
  profile: { variant: 'mote',  count: 12 },
  rating:  { variant: 'mote',  count: 14 },
  events:  { variant: 'dust',  count: 10 },
  shop:    { variant: 'mote',  count: 12 },
  equipment: { variant: 'ember', count: 14 },
  forge:   { variant: 'ember', count: 14 },
  upgrades: { variant: 'dust', count: 12 },
  display: { variant: 'mote',  count: 12 },
  institute: { variant: 'mote', count: 14 },
  'battle-lobby': { variant: 'ember', count: 12 },
  mines:   { variant: 'dust',  count: 12 },
  guild:   { variant: 'mote',  count: 14 },
  backpack: { variant: 'ember', count: 10 },
  chest:   { variant: 'mote',  count: 12 },
};

// ============================================================
//  ПРИЗЫВ ГЕРОЕВ: переворачивающиеся карты + полноэкранный Rewards
// ============================================================
const RARITY_STYLES = {
  legendary: { key: 'legendary', color: '#c0392b', glow: 'rgba(192,57,43,0.85)' },
  epic:      { key: 'epic',      color: '#f6cd5f', glow: 'rgba(246,205,95,0.75)' },
  rare:      { key: 'rare',      color: '#b27cff', glow: 'rgba(178,124,255,0.65)' },
  common:    { key: 'common',    color: '#5aa7e0', glow: 'rgba(90,167,224,0.5)' },
};
const CATALOG_RARITY_TO_KEY = { blue:'common', purple:'rare', gold:'epic', legendary:'legendary' };
// Принимает целого героя (не просто число) — ищет его реальную редкость в каталоге по templateId.
// Раньше угадывали по maxStars напрямую, но maxStars теперь только 5 или 10 (потолок звёзд слияния),
// а не индикатор редкости — потому обычные светились как легендарки и наоборот.
function rarityOf(hero) {
  const catalogHero = HEROES_CATALOG.find(c => c.templateId === hero.templateId);
  const key = catalogHero
    ? (CATALOG_RARITY_TO_KEY[catalogHero.rarity] || 'common')
    : (hero.maxStars > 5 ? 'epic' : 'common');
  return RARITY_STYLES[key];
}

function SummonCard({ hero, revealed, onClick }) {
  const rarity = rarityOf(hero);
  const portrait = HERO_LOCAL[hero.templateId]?.portrait || hero.image;
  return (
    <button
      className={`summon-card summon-card-${rarity.key} ${revealed ? 'summon-card-revealed' : ''}`}
      onClick={() => revealed && onClick(hero)}
    >
      <div className="summon-card-inner" style={{ '--rarity-color': rarity.color, '--rarity-glow': rarity.glow }}>
        <div className="summon-card-face summon-card-back">
          <span className="summon-card-emblem">⚜️</span>
        </div>
        <div className="summon-card-face summon-card-front">
          <div className="summon-card-img">
            <img src={portrait} alt={hero.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
          </div>
          <p className="summon-card-name">{hero.name}</p>
        </div>
      </div>
    </button>
  );
}

// Фоны экрана Rewards — положи картинки в public/images/rewards-bg/
const REWARDS_BACKGROUNDS = [
  '/images/rewards-bg/hall.jpg',
  '/images/rewards-bg/throne.jpg',
];

function RewardsSplash({ hero, index, total, onNext, onSkipAll }) {
  const rarity = rarityOf(hero);
  const isHighRarity = rarity.key === 'epic' || rarity.key === 'legendary';
  const portrait = HERO_LOCAL[hero.templateId]?.portrait || hero.image;
  const [bg] = useState(() => REWARDS_BACKGROUNDS[Math.floor(Math.random() * REWARDS_BACKGROUNDS.length)]);
  return (
    <div
      className={`rewards-splash ${isHighRarity ? 'rewards-splash-shake' : ''}`}
      style={{ '--rarity-color': rarity.color, '--rarity-glow': rarity.glow }}
      onClick={onNext}
    >
      <img className="rewards-splash-bg" src={bg} alt=""
        onError={(e) => { e.target.style.display = 'none'; }} />
      <div className="rewards-splash-counter">{index + 1} из {total}</div>
      {onSkipAll && (
        <button className="rewards-skip-btn" onClick={(e) => { e.stopPropagation(); onSkipAll(); }}>
          Пропустить ›
        </button>
      )}
      <div className="rewards-splash-art">
        <img src={portrait} alt={hero.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
      </div>
      <div className="rewards-splash-info">
        <h2 className="rewards-title">✦ Rewards ✦</h2>
        <p className="rewards-hero-name">{hero.name}</p>
        <StarRow stars={hero.stars} maxStars={hero.maxStars} />
        {hero.isDuplicate && hero.wentToBackpack && (
          <p className="rewards-dust-badge">🎒 Дубликат! Карта отправлена в рюкзак</p>
        )}
        {hero.isDuplicate && !hero.wentToBackpack && (
          <p className="rewards-dust-badge">🧪 Рюкзак полон! +{hero.dustGained} Пыли Героев</p>
        )}
      </div>
      <p className="rewards-tap-hint">Нажмите в любом месте, чтобы продолжить</p>
    </div>
  );
}

function SummonReveal({ pulls, title, onDone, onAgain }) {
  const [phase, setPhase] = useState('showcase'); // 'showcase' | 'grid'
  const [showcase, setShowcase] = useState(0);

  useEffect(() => {
    setPhase('showcase');
    setShowcase(0);
  }, [pulls]);

  function nextShowcase() {
    setShowcase(prev => {
      const next = prev + 1;
      if (next >= pulls.length) { setPhase('grid'); return prev; }
      return next;
    });
  }

  function skipToGrid() { setPhase('grid'); }

  // Ромбовидное расположение карт (как в референсе) — схема рядов по количеству карт
  const DIAMOND_LAYOUTS = { 10: [2,3,3,2], 5: [1,2,2], 3: [1,1,1], 1: [1] };
  const layout = DIAMOND_LAYOUTS[pulls.length] || [pulls.length];
  const rows = [];
  let cursor = 0;
  for (const count of layout) {
    rows.push(pulls.slice(cursor, cursor + count));
    cursor += count;
  }

  return (
    <div className="summon-reveal">
      {phase === 'showcase' && pulls[showcase] && (
        <RewardsSplash
          hero={pulls[showcase]}
          index={showcase}
          total={pulls.length}
          onNext={nextShowcase}
          onSkipAll={skipToGrid}
        />
      )}

      {phase === 'grid' && (
        <>
          <div className="summon-reveal-header">
            {title && <h3>{title}</h3>}
          </div>
          <div className="summon-diamond">
            {rows.map((row, ri) => (
              <div key={ri} className="summon-diamond-row">
                {row.map((hero, i) => (
                  <SummonCard key={`${ri}-${i}-${hero.name}`} hero={hero} revealed={true} onClick={() => {}} />
                ))}
              </div>
            ))}
          </div>
          <div className="summon-actions">
            <button className="btn btn-ghost" onClick={onDone}>‹ Назад в Алтарь</button>
            {onAgain && <button className="btn btn-gold" onClick={onAgain}>🔮 Ещё раз</button>}
          </div>
        </>
      )}
    </div>
  );
}

// ============================================================
//  ВЕРХНЯЯ ПАНЕЛЬ: уровень Лорда + опыт + ресурсы + таймер похода
// ============================================================
function heroPortraitSrc(templateId) {
  if (!templateId) return null;
  const local = HERO_LOCAL[templateId];
  return local?.battlePortrait || local?.portrait || `/images/heroes/${templateId}.png`;
}

function resolveLordAvatar(user, heroes) {
  const tid = user?.lordAvatarTemplateId;
  if (tid) return heroPortraitSrc(tid);
  const first = heroes?.[0];
  if (first?.templateId) return heroPortraitSrc(first.templateId);
  return LORD_EMBLEM;
}

function heroCodexPortraitSrc(hero) {
  if (!hero) return null;
  return heroPortraitSrc(hero.templateId);
}

function heroPortraitFrameClass(hero) {
  const local = HERO_LOCAL[hero.templateId] || {};
  const rarity = local.rarity || (hero.maxStars > 5 ? 'epic' : 'blue');
  return rarity === 'gold' ? 'gold' : rarity === 'legendary' || rarity === 'epic' ? 'red' : 'bronze';
}

const heroCodexFrameClass = heroPortraitFrameClass;

function SoonModal({ title, onClose }) {
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet sheet--soon" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="soon-modal-title">{title}</h3>
        <p className="soon-modal-text">Скоро</p>
        <button type="button" className="btn btn-gold" onClick={onClose}>Понятно</button>
      </div>
    </div>
  );
}

function MailModal({ onClose }) {
  const messages = [
    { id: 1, title: 'Добро пожаловать в Эрадон!', text: 'Собери отряд из трёх героев и отправляйся в бой.', time: 'Сегодня' },
    { id: 2, title: 'Ежедневная награда', text: 'Заходи каждый день — награды растут с серией входов.', time: 'Вчера' },
    { id: 3, title: 'Система', text: 'Новые территории и альянсы появятся в следующих обновлениях.', time: '2 дня назад' },
  ];
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 style={{ fontFamily: 'Cinzel', color: 'var(--gold-bright)', margin: '0 0 12px' }}>📬 Почта</h3>
        <div className="mail-list">
          {messages.map((m) => (
            <div key={m.id} className="mail-item">
              <p className="mail-item-title">{m.title}</p>
              <p className="mail-item-text">{m.text}</p>
              <span className="mail-item-time">{m.time}</span>
            </div>
          ))}
        </div>
        <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>Закрыть</button>
      </div>
    </div>
  );
}

const RES_ICON_PATHS = {
  gold: '/images/ui/res/res-gold.png',
  wood: '/images/ui/res/res-wood.png',
  stone: '/images/ui/res/res-stone.png',
  food: '/images/ui/res/res-food.png',
  iron: '/images/ui/res/res-iron.png',
  crystals: '/images/ui/res/res-crystal.png',
  summonCards: '/images/ui/res/res-summon-card.png',
};

const CHEST_ICON_PATHS = {
  wood: '/images/ui/chest/chest-wood.png',
  iron: '/images/ui/chest/chest-iron.png',
  gold: '/images/ui/chest/chest-gold.png',
};

const LORD_EMBLEM = '/images/ui/hub/hub-castle.png';

const RES_META = {
  gold: { color: '#f6cd5f', emoji: '🪙', label: 'Золото' },
  wood: { color: '#8b5e3c', emoji: '🪵', label: 'Дерево' },
  stone: { color: '#9aa8b8', emoji: '🪨', label: 'Камень' },
  food: { color: '#6fcf97', emoji: '🌾', label: 'Еда (≈дерево)' },
  iron: { color: '#7a8a9a', emoji: '⚙️', label: 'Железо (≈камень)' },
  crystals: { color: '#b57cff', emoji: '💎', label: 'Алмазы' },
  summonCards: { color: '#e8b94d', emoji: '🃏', label: 'Карта призыва' },
};

const SUMMON_COST = {
  single: { cards: 1, crystals: 100 },
  multi: { cards: 10, crystals: 900 },
};
const SUMMON_PITY_MAX = 30;
const ALTAR_PORTRAIT = '/images/ui/altar-summon-heroes.jpg';

function fmtIncPerSec(n) {
  const v = Number(n) || 0;
  if (v >= 1000000) return `+${(v / 1000000).toFixed(1)}M`;
  if (v >= 1000) return `+${(v / 1000).toFixed(1)}k`;
  if (v >= 100) return `+${Math.round(v)}`;
  if (v <= 0) return '';
  return `+${v.toFixed(1)}`;
}

function buildResourceRows(resources, income = {}, variant = 'panel') {
  const res = resources || {};
  const inc = income || {};
  const food = Math.floor((res.wood || 0) * 0.12);
  const iron = Math.floor((res.stone || 0) * 0.1);
  const crystals = res.crystals || 0;
  const rows = [
    { id: 'gold', icon: RES_ICON_PATHS.gold, ...RES_META.gold, value: res.gold, inc: inc.gold, max: res.goldCap || 0 },
    { id: 'wood', icon: RES_ICON_PATHS.wood, ...RES_META.wood, value: res.wood, inc: inc.wood },
    { id: 'stone', icon: RES_ICON_PATHS.stone, ...RES_META.stone, value: res.stone, inc: inc.stone },
    { id: 'food', icon: RES_ICON_PATHS.food, ...RES_META.food, value: food, inc: (inc.wood || 0) * 0.12, derived: true },
    { id: 'iron', icon: RES_ICON_PATHS.iron, ...RES_META.iron, value: iron, inc: (inc.stone || 0) * 0.1, derived: true },
    { id: 'crystals', icon: RES_ICON_PATHS.crystals, ...RES_META.crystals, value: crystals, inc: inc.crystals || 0 },
  ];
  if (variant === 'hub') {
    return rows.filter((r) => ['gold', 'wood', 'stone', 'crystals'].includes(r.id));
  }
  return rows;
}

function ResourceBar({ resources, income, variant = 'panel' }) {
  const rows = buildResourceRows(resources, income, variant);
  return (
    <div className={`game-res-bar game-res-bar--${variant}`}>
      {rows.map((r) => (
        <div key={r.id} className="game-res-chip" title={r.derived ? `${r.label} — показатель, не тратится при улучшениях` : r.label}>
          <span className="game-res-chip__dot" style={{ '--res-color': r.color }} aria-hidden />
          {r.icon ? (
            <span className="game-res-chip__icon-wrap">
              <NavIcon src={r.icon} alt="" className="game-res-chip__icon-img" />
            </span>
          ) : (
            <span className="game-res-chip__emoji">{r.emoji}</span>
          )}
          <div className="game-res-chip__body">
            <div className="game-res-chip__amount">
              {fmt(Math.floor(r.value))}
              {r.max > 0 && (
                <span className="game-res-chip__max">/ {fmt(r.max)}</span>
              )}
            </div>
            {fmtIncPerSec(r.inc) && (
              <div className="game-res-chip__inc">{fmtIncPerSec(r.inc)}/сек</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function LordStrip({ lord, lordNick, xpPercent, onAvatarClick, compact = false, avatarSrc }) {
  const src = avatarSrc || LORD_EMBLEM;
  return (
    <div className={`lord-strip ${compact ? 'lord-strip--compact' : ''}`}>
      <button type="button" className="lord-strip__avatar" onClick={onAvatarClick} aria-label="Профиль лорда">
        <span className="lord-strip__avatar-ring" />
        {src ? (
          <img className="lord-strip__avatar-img hero-bust-crop" src={src} alt="" onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }} />
        ) : null}
        <span className="lord-strip__avatar-icon" style={{ display: src ? 'none' : 'flex' }}>👑</span>
        <span className="lord-strip__avatar-lvl">{lord.level}</span>
      </button>
      <div className="lord-strip__info">
        <span className="lord-strip__name">{lordNick || 'Лорд'}</span>
        <span className="lord-strip__level">Уровень {lord.level}</span>
        <div className="lord-strip__xp-track">
          <div className="lord-strip__xp-fill" style={{ width: `${xpPercent}%` }} />
        </div>
        {!compact && (
          <span className="lord-strip__xp-text">{lord.xp} / {lord.xpToNext} опыта</span>
        )}
      </div>
    </div>
  );
}

function TabTransition({ tabKey, children }) {
  return (
    <div key={tabKey} className="tab-transition">
      {children}
    </div>
  );
}

function ResourceFloatLayer({ floats }) {
  if (!floats.length) return null;
  return (
    <div className="resource-float-layer" aria-hidden>
      {floats.map((f) => (
        <span
          key={f.id}
          className="resource-float"
          style={{ left: `${f.x}%`, top: `${f.y}%`, '--float-color': RES_META[f.key]?.color || '#6fcf97' }}
        >
          +{fmt(Math.floor(f.amount))}
        </span>
      ))}
    </div>
  );
}

function TopPanel({ resources, income, lord, lordNick, expedition, onClaimExpedition, expeditionTimeLeft, heroes, activeSquad, onGoHome, lordAvatarSrc }) {
  const xpPercent = Math.min(100, Math.round((lord.xp / lord.xpToNext) * 100));
  return (
    <div className="top-panel">
      <div className="top-panel__row">
        <LordStrip
          lord={lord}
          lordNick={lordNick}
          xpPercent={xpPercent}
          onAvatarClick={onGoHome}
          compact
          avatarSrc={lordAvatarSrc}
        />
        {heroes && activeSquad && (
          <div className="squad-widget" title="Текущий отряд">
            {activeSquad.map((uid, i) => {
              const hero = uid ? heroes.find(h => h.uid === uid) : null;
              return (
                <div key={i} className={`squad-widget-slot ${hero ? 'squad-widget-filled' : ''}`}>
                  {hero ? (
                    <HeroPortrait
                      src={heroPortraitSrc(hero.templateId)}
                      frame={heroPortraitFrameClass(hero)}
                      size="xs"
                      alt={hero.name}
                    />
                  ) : (
                    <span>➕</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ResourceBar resources={resources} income={income} variant="panel" />

      {expedition.active && (
        <div className={`expedition-strip ${expedition.ready ? 'expedition-ready' : ''}`}>
          <span>🚩 Поход героев</span>
          {expedition.ready ? (
            <button className="btn-tiny" onClick={onClaimExpedition}>Забрать награду</button>
          ) : (
            <span className="expedition-timer">{expeditionTimeLeft}</span>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================
//  СИСТЕМА СНАРЯЖЕНИЯ (общая для профиля игрока)
// ============================================================
const EQUIP_SLOTS = ['weapon','armor','helm','boots','ring'];
const EQUIP_META  = {
  weapon:  { icon:'⚔️',  name:'Оружие',    stat:'str' },
  armor:   { icon:'🛡️',  name:'Броня',     stat:'sta' },
  helm:    { icon:'⛑️',  name:'Шлем',      stat:'sta' },
  boots:   { icon:'👢',  name:'Сапоги',    stat:'agi' },
  ring:    { icon:'💍',  name:'Кольцо',    stat:'int' },
  amulet:  { icon:'📿',  name:'Амулет',    stat:'acc' },
};
const RARITY_CRAFT = {
  common:    { label:'Обычное',    color:'#9aa3ad' },
  rare:      { label:'Редкое',     color:'#5aa7e0' },
  epic:      { label:'Эпическое',  color:'#f6cd5f' },
  legendary: { label:'Легендарное',color:'#c0392b' },
};

const SPECIAL_LABELS = {
  critDamage: 'Крит. урон',
  attackSpeed: 'Скорость атаки',
  finalDamage: 'Финальный урон',
  damageAbsorb: 'Поглощение урона',
};

function formatEquipSpecial(special) {
  if (!special?.type) return null;
  const pct = Math.round((special.value || 0) * 100);
  return `+${pct}% ${SPECIAL_LABELS[special.type] || special.type}`;
}

function resolveEquipmentFromUser(user, catalog) {
  const byId = Object.fromEntries((catalog || []).map(r => [r.id, r]));
  const equipped = {};
  Object.entries(user?.equipped || {}).forEach(([slot, id]) => {
    if (byId[id]) equipped[slot] = byId[id];
  });
  const inventory = (user?.equipmentInventory || []).map(id => byId[id]).filter(Boolean);
  return { equipped, inventory };
}

function calcEquipBonus(equippedMap) {
  const total = { str: 0, int: 0, sta: 0, agi: 0, acc: 0 };
  Object.values(equippedMap || {}).forEach(item => {
    if (!item?.bonus) return;
    Object.entries(item.bonus).forEach(([k, v]) => { if (total[k] !== undefined) total[k] += v; });
  });
  return total;
}

function calcEquipSpecials(equippedMap) {
  const out = { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0 };
  Object.values(equippedMap || {}).forEach(item => {
    if (!item?.special?.type || out[item.special.type] === undefined) return;
    out[item.special.type] += item.special.value || 0;
  });
  return out;
}

// ── Профиль ──────────────────────────────────────────────────
function RankChestsSection({ userId, power, onClaimed }) {
  const [tiers, setTiers] = useState(null);
  const [msg, setMsg]     = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api(`/api/rank/tiers/${userId}`);
      setTiers(data.tiers);
    } catch {}
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function handleClaim(tierId) {
    try {
      const data = await api('/api/rank/claim', { userId, tierId });
      setMsg(`✅ Получен ${data.tier.name}!`);
      setTimeout(() => setMsg(''), 2000);
      onClaimed(data.tier);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2000); }
  }

  if (!tiers) return null;

  return (
    <div className="rank-chests">
      <h3 className="section-title">🎁 Сундуки за мощь</h3>
      {msg && <p className="forge-msg">{msg}</p>}
      <div className="rank-chest-list">
        {tiers.map(t => (
          <div key={t.id} className={`rank-chest-card ${!t.unlocked ? 'rank-chest-locked' : ''} ${t.claimed ? 'rank-chest-claimed' : ''}`}>
            <span className="rank-chest-icon">{t.icon}</span>
            <div className="rank-chest-info">
              <p className="rank-chest-name">{t.name}</p>
              <p className="rank-chest-req">Мощь {fmt(t.minPower)}+</p>
              <p className="rank-chest-reward">🪙 {fmt(t.gold)} · 💎 {fmt(t.crystals)}</p>
            </div>
            {t.claimed ? (
              <span className="rank-chest-done">✓</span>
            ) : t.unlocked ? (
              <button className="btn-tiny" onClick={() => handleClaim(t.id)}>Забрать</button>
            ) : (
              <span className="rank-chest-lock">🔒</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function InviteFriendSection({ userId, referralCount }) {
  function handleInvite() {
    const link = `https://t.me/${TELEGRAM_BOT_USERNAME}?startapp=ref_${userId}`;
    shareInviteLink(link);
  }

  return (
    <div className="invite-card">
      <div className="invite-card-left">
        <span className="invite-icon">👥</span>
        <div>
          <p className="invite-title">Пригласи друга</p>
          <p className="invite-sub">+300 🪙 и +50 💎 за каждого · Приглашено: {referralCount}</p>
        </div>
      </div>
      <button className="btn-tiny" onClick={handleInvite}>Пригласить</button>
    </div>
  );
}

function ProfileTab({ userId, lordNick, lordLevel, lord, power, equipBonus, equipSpecials, equipped, inventory, resources, buildings, heroes, lordAvatarTemplateId, onNavigateForge, onNavigateRating, onNavigateGuild, wins, losses, referralCount, onLocalReward, onUserUpdate, vip, solana }) {
  const equipPower   = Object.values(equipBonus).reduce((s,v)=>s+v,0)*3;
  const totalPower   = power + equipPower;
  const winRate      = wins + losses > 0 ? Math.round((wins/(wins+losses))*100) : 0;
  const xpPercent    = Math.min(100, Math.round(lord.xp / lord.xpToNext * 100));
  const [avatarBusy, setAvatarBusy] = useState(false);
  const profileAvatarSrc = resolveLordAvatar({ lordAvatarTemplateId }, heroes);

  async function pickAvatar(templateId) {
    if (avatarBusy) return;
    setAvatarBusy(true);
    try {
      const data = await api('/api/profile/avatar', { userId, templateId });
      onUserUpdate(data.user);
    } catch (e) { /* ignore */ }
    setAvatarBusy(false);
  }

  const profileMenu = [
    { icon: '🥇', label: 'Рейтинг', sub: 'Таблица лидеров', action: onNavigateRating },
    { icon: '⚒️', label: 'Кузница', sub: 'Крафт снаряжения', action: onNavigateForge },
    { icon: '🛡️', label: 'Альянс', sub: 'Гильдии и босс', action: onNavigateGuild },
    { icon: '🎁', label: 'Сундуки за мощь', sub: 'Награды за прогресс', anchor: 'profile-rank-chests' },
    { icon: '👥', label: 'Друзья', sub: `Приглашено: ${referralCount}`, anchor: 'profile-friends' },
  ];

  function scrollToAnchor(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Реальные бонусы построек — те же формулы, что и в бэкенде/фронте, показываем честно
  const kazarmaLvl = buildings?.kazarma?.level || 1;
  const kuznitsaLvl = buildings?.kuznitsa?.level || 1;
  const akademiyaLvl = buildings?.akademiya?.level || 1;
  const laboratoriyaLvl = buildings?.laboratoriya?.level || 1;
  const arenaLvl = buildings?.arena?.level || 1;
  const sokrovLvl = buildings?.sokrovischnitsa?.level || 1;

  const castleBonuses = [
    { icon:'⚔️', name:'Казарма',       text:`+${kazarmaLvl*3}% урон в бою, +${kazarmaLvl*5}% HP героев`, lvl:kazarmaLvl },
    { icon:'⚒️', name:'Кузница',       text:`−${Math.min(kuznitsaLvl*4,60)}% стоимость крафта`,          lvl:kuznitsaLvl },
    { icon:'📜', name:'Академия',      text:`+${akademiyaLvl*6}% опыта Лорда`,                            lvl:akademiyaLvl },
    { icon:'🧪', name:'Лаборатория',   text:`−${Math.min(laboratoriyaLvl*4,60)}% стоимость навыков`,      lvl:laboratoriyaLvl },
    { icon:'🏟️', name:'Арена',         text:`+${arenaLvl*4}% урон в PvP`,                                 lvl:arenaLvl },
    { icon:'💰', name:'Сокровищница',  text:`Лимит золота +${sokrovLvl*500}`,                              lvl:sokrovLvl },
  ];

  return (
    <div className="tab-content profile-tab">
      <TabTitleRow titleImg={TAB_ICONS.profile} title="Профиль Лорда" helpTitle="Профиль — ваш прогресс">
        <p>Здесь видны реальные бонусы от зданий замка — они уже работают в бою и экономике.</p>
      </TabTitleRow>

      <div className="profile-rok-hero">
        <div className="profile-rok-banner">
          <div className="profile-rok-banner-vignette" />
        </div>

        <div className="profile-rok-avatar-wrap">
          <div className="profile-rok-avatar-frame">
            <div className="profile-rok-avatar-inner">
              <img className="profile-rok-avatar-img hero-bust-crop" src={profileAvatarSrc} alt="" onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }} />
              <span className="profile-rok-avatar-icon" style={{ display: 'none' }}>👑</span>
            </div>
            <span className="profile-rok-level-ring">{lordLevel}</span>
          </div>
        </div>

        <h2 className="profile-rok-name">{lordNick || 'Лорд'}</h2>
        <p className="profile-rok-kingdom">Королевство Крови · ID {userId.slice(0, 8)}</p>

        <div className="profile-rok-power-row">
          <span className="profile-rok-power-icon">⚡</span>
          <span className="profile-rok-power-val">{fmt(totalPower)}</span>
          <span className="profile-rok-power-label">Мощь</span>
        </div>

        {vip ? (
          <div className="profile-rok-vip">
            <span className="profile-rok-vip-badge">VIP {vip.level}</span>
            <span className="profile-rok-vip-sub">
              {vip.next
                ? `${fmt(vip.spent)}/${fmt(vip.next.need)} 💎 до VIP ${vip.next.level}`
                : 'Максимальный VIP'}
            </span>
          </div>
        ) : (
          <div className="profile-rok-vip profile-rok-vip--empty">
            <span className="profile-rok-vip-badge profile-rok-vip-badge--dim">VIP 0</span>
            <span className="profile-rok-vip-sub">Покупки в магазине повышают VIP</span>
          </div>
        )}

        <div className="profile-rok-xp">
          <div className="profile-rok-xp-header">
            <span>Уровень {lordLevel}</span>
            <span>{lord.xp}/{lord.xpToNext} XP</span>
          </div>
          <div className="profile-xp-bar profile-rok-xp-bar">
            <div className="profile-xp-fill" style={{ width: `${xpPercent}%` }} />
          </div>
        </div>
      </div>

      <div className="profile-rok-stats">
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">🏆</span>
          <b>{wins}</b>
          <small>Побед</small>
        </div>
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">💀</span>
          <b>{losses}</b>
          <small>Поражений</small>
        </div>
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">📊</span>
          <b>{winRate}%</b>
          <small>Винрейт</small>
        </div>
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">👥</span>
          <b>{referralCount}</b>
          <small>Друзья</small>
        </div>
      </div>

      <div className="profile-rok-res-strip">
        <div className="profile-rok-res"><NavIcon src={RES_ICON_PATHS.gold} alt="" className="profile-rok-res__icon" /><b>{fmt(resources.gold)}</b></div>
        <div className="profile-rok-res"><NavIcon src={RES_ICON_PATHS.wood} alt="" className="profile-rok-res__icon" /><b>{fmt(resources.wood)}</b></div>
        <div className="profile-rok-res"><NavIcon src={RES_ICON_PATHS.stone} alt="" className="profile-rok-res__icon" /><b>{fmt(resources.stone)}</b></div>
        <div className="profile-rok-res"><NavIcon src={RES_ICON_PATHS.crystals} alt="" className="profile-rok-res__icon" /><b>{fmt(resources.crystals)}</b></div>
      </div>

      <Web3TokenPanel userId={userId} solana={solana} onUserUpdate={onUserUpdate} />

      {heroes?.length > 0 && (
        <div className="profile-avatar-picker">
          <h3 className="section-title">Аватар Лорда</h3>
          <p className="profile-avatar-picker__hint">Выберите портрет из своих героев</p>
          <div className="profile-avatar-picker__grid">
            <button
              type="button"
              className={`profile-avatar-picker__slot ${!lordAvatarTemplateId ? 'profile-avatar-picker__slot--active' : ''}`}
              disabled={avatarBusy}
              onClick={() => pickAvatar(null)}
              title="Эмблема замка"
            >
              <NavIcon src={LORD_EMBLEM} alt="" />
            </button>
            {heroes.map((h) => (
              <button
                key={h.uid}
                type="button"
                className={`profile-avatar-picker__slot ${lordAvatarTemplateId === h.templateId ? 'profile-avatar-picker__slot--active' : ''}`}
                disabled={avatarBusy}
                onClick={() => pickAvatar(h.templateId)}
                title={h.name}
              >
                <HeroPortrait
                  src={heroPortraitSrc(h.templateId)}
                  frame={heroPortraitFrameClass(h)}
                  size="avatar"
                  alt={h.name}
                  element={HERO_LOCAL[h.templateId]?.element}
                />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="profile-rok-menu">
        {profileMenu.map(item => (
          <button
            key={item.label}
            type="button"
            className="profile-rok-menu-row"
            onClick={() => (item.action ? item.action() : scrollToAnchor(item.anchor))}
          >
            <span className="profile-rok-menu-icon">{item.icon}</span>
            <span className="profile-rok-menu-text">
              <span className="profile-rok-menu-label">{item.label}</span>
              <span className="profile-rok-menu-sub">{item.sub}</span>
            </span>
            <span className="profile-rok-menu-chevron">›</span>
          </button>
        ))}
      </div>

      <div className="power-breakdown-card profile-rok-panel">
        <div className="power-breakdown-total">
          <span className="power-breakdown-icon">⚡</span>
          <div>
            <p className="power-breakdown-val">{fmt(totalPower)}</p>
            <p className="power-breakdown-label">Разбивка мощи</p>
          </div>
        </div>
        <div className="power-breakdown-bars">
          {[
            { label:'Герои',     val: power,      max: totalPower, color:'#e8b94d' },
            { label:'Снаряжение',val: equipPower,  max: totalPower, color:'#5aa7e0' },
          ].map(row => (
            <div key={row.label} className="power-breakdown-row">
              <span className="power-breakdown-row-label">{row.label}</span>
              <div className="power-breakdown-row-track">
                <div className="power-breakdown-row-fill"
                  style={{ width:`${row.max>0?Math.round(row.val/row.max*100):0}%`, background:row.color }} />
              </div>
              <span className="power-breakdown-row-val">{fmt(row.val)}</span>
            </div>
          ))}
        </div>
        {vip?.bonusIncome > 0 && (
          <div className="profile-rok-vip-bonuses">
            <span>+{Math.round(vip.bonusIncome * 100)}% доход</span>
            <span>+{Math.round(vip.bonusCombat * 100)}% урон</span>
          </div>
        )}
      </div>

      {/* ── Слоты снаряжения ── */}
      <h3 className="section-title">🛡️ Снаряжение</h3>
      <div className="profile-equip-grid">
        {EQUIP_SLOTS.map(slot => {
          const item = equipped[slot];
          const meta = EQUIP_META[slot];
          return (
            <div key={slot} className={`profile-slot ${item ? 'profile-slot-filled profile-slot-'+item.rarity : 'profile-slot-empty'}`}>
              <span className="profile-slot-icon">{item ? meta.icon : '➕'}</span>
              {item ? (
                <>
                  <p className="profile-slot-name">{item.name}</p>
                  <p className="profile-slot-bonus">
                    {Object.entries(item.bonus).map(([k,v])=>`+${v} ${k.toUpperCase()}`).join(' ')}
                  </p>
                </>
              ) : (
                <p className="profile-slot-empty-label">{meta.name}</p>
              )}
            </div>
          );
        })}
      </div>

      {Object.values(equipBonus).some(v=>v>0) && (
        <div className="profile-equip-bonus">
          <p className="profile-equip-bonus-title">Бонус снаряжения к характеристикам</p>
          <div className="profile-bonus-row">
            {Object.entries(equipBonus).filter(([,v])=>v>0).map(([k,v])=>(
              <span key={k} className="profile-bonus-chip">+{v} {k.toUpperCase()}</span>
            ))}
          </div>
        </div>
      )}
      {Object.values(equipSpecials || {}).some(v => v > 0) && (
        <div className="profile-equip-bonus profile-equip-bonus--special">
          <p className="profile-equip-bonus-title">Особые бонусы легендарок (в бою)</p>
          <div className="profile-bonus-row">
            {Object.entries(equipSpecials).filter(([,v]) => v > 0).map(([k, v]) => (
              <span key={k} className="profile-bonus-chip profile-bonus-chip--legend">+{Math.round(v * 100)}% {SPECIAL_LABELS[k]}</span>
            ))}
          </div>
        </div>
      )}

      {/* ── Реальные бонусы замка ── */}
      <h3 className="section-title">🏰 Бонусы замка</h3>
      <div className="castle-bonus-list">
        {castleBonuses.map(b => (
          <div key={b.name} className="castle-bonus-row">
            <span className="castle-bonus-icon">{b.icon}</span>
            <div className="castle-bonus-info">
              <p className="castle-bonus-name">{b.name} <span className="castle-bonus-lvl">ур.{b.lvl}</span></p>
              <p className="castle-bonus-text">{b.text}</p>
            </div>
          </div>
        ))}
      </div>

      {/* 🔧 Временная кнопка для теста — потом можно удалить этот блок */}
      <button
        className="btn btn-ghost"
        style={{ marginTop: 10, fontSize: 11, opacity: 0.6 }}
        onClick={async () => {
          try {
            const data = await api('/api/debug/give-resources', { userId, crystals: 1000000 });
            onUserUpdate(data.user);
          } catch (e) { window.alert('Ошибка: ' + e.message); }
        }}
      >
        🔧 [Тест] +1 000 000 💎 алмазов
      </button>

      <div id="profile-rank-chests">
        <RankChestsSection userId={userId} power={totalPower} onClaimed={(tier) => onLocalReward(tier)} />
      </div>

      <h3 className="section-title" id="profile-friends">👥 Друзья</h3>
      <InviteFriendSection userId={userId} referralCount={referralCount} />
    </div>
  );
}

// ── Кузница / крафт ──────────────────────────────────────────
function ForgeTab({ resources, inventory, equipped, recipes, onCraft, onEquip, onUnequip, kuznitsaLevel, userId, onUserUpdate, lordLevel, heroes, embedded = false }) {
  const [filterSlot, setFilterSlot] = useState('all');
  const [craftMsg,   setCraftMsg]   = useState('');
  const [subTab, setSubTab]         = useState('gear'); // 'gear' | 'amulets'
  const slots = ['all', ...EQUIP_SLOTS];

  const maxHeroLevel = heroes && heroes.length ? Math.max(...heroes.map(h => h.level)) : 1;
  const discount = Math.min(0.6, (kuznitsaLevel || 1) * 0.04); // -4% за уровень, максимум -60%
  const recipesList = recipes?.length ? recipes : EQUIPMENT_CATALOG_LOCAL;
  const recipesFiltered = filterSlot === 'all' ? recipesList : recipesList.filter(r => r.slot === filterSlot);

  function discountedCost(cost) {
    const out = {};
    Object.entries(cost).forEach(([k, v]) => { out[k] = Math.round(v * (1 - discount)); });
    return out;
  }

  function canAfford(cost) {
    const dcost = discountedCost(cost);
    return !findMissingSpendableResource(resources, dcost);
  }

  async function handleCraft(recipe) {
    if (maxHeroLevel < recipe.reqLevel) { setCraftMsg(`Нужен герой ${recipe.reqLevel} уровня!`); setTimeout(()=>setCraftMsg(''),2500); return; }
    const dcost = discountedCost(recipe.cost);
    if (!canAfford(recipe.cost)) {
      setCraftMsg(insufficientResourcesMessage(resources, dcost));
      setTimeout(()=>setCraftMsg(''),2500);
      return;
    }
    try {
      await onCraft(recipe);
      setCraftMsg(`✅ Скрафтовано: ${recipe.name}`);
    } catch (e) {
      setCraftMsg(e.message || 'Ошибка крафта');
    }
    setTimeout(()=>setCraftMsg(''),2500);
  }

  const body = (
    <>
      {!embedded && (
        <TabTitleRow titleImg={TAB_ICONS.forge} title="Кузница" helpTitle="Кузница — как это работает">
          <p>Крафт снаряжения из ресурсов — бонусы действуют на весь отряд в бою.</p>
          <p>Чем выше уровень Кузницы — тем дешевле крафт.</p>
          <p><b>Легендарные</b> предметы дают уникальный боевой бонус (один на шмот): крит. урон, скорость атаки, финальный урон или поглощение.</p>
          <p><b>Амулеты</b> — отдельный раздел: особые боевые способности.</p>
        </TabTitleRow>
      )}

      <div className="castle-inner-tabs" style={{ marginBottom: 12 }}>
        <button type="button" className={`cit-btn ${subTab === 'gear' ? 'cit-active' : ''}`} onClick={() => setSubTab('gear')}>⚔️ Снаряжение</button>
        <button type="button" className={`cit-btn ${subTab === 'amulets' ? 'cit-active' : ''}`} onClick={() => setSubTab('amulets')}>🔺 Амулеты</button>
      </div>

      {subTab === 'amulets' ? (
        <AmuletsSection userId={userId} resources={resources} onUserUpdate={onUserUpdate} lordLevel={lordLevel} />
      ) : (
      <>
      {discount > 0 && (
        <div className="forge-discount-banner">
          🏗️ Кузница ур.{kuznitsaLevel}: скидка на крафт −{Math.round(discount * 100)}%
        </div>
      )}

      <div className="forge-filter">
        {slots.map(s => (
          <button key={s} type="button" className={`cdx-filter-btn forge-filter-btn ${filterSlot === s ? 'cdx-filter-active' : ''}`}
            onClick={() => setFilterSlot(s)}>
            {s === 'all' ? 'Все' : (
              <>
                <span className="forge-filter-btn__icon">{EQUIP_META[s].icon}</span>
                <span>{EQUIP_META[s].name}</span>
              </>
            )}
          </button>
        ))}
      </div>

      {craftMsg && <p className="forge-msg">{craftMsg}</p>}

      {Object.values(equipped).some(Boolean) && (
        <div className="forge-equipped-bar">
          <span className="forge-eq-label">📦 Одето:</span>
          {EQUIP_SLOTS.map(slot => equipped[slot] && (
            <button key={slot} type="button" className="forge-equipped-chip" onClick={() => onUnequip(slot)}>
              {EQUIP_META[slot].icon} {equipped[slot].name} ✕
            </button>
          ))}
        </div>
      )}

      <div className={`forge-list ${embedded ? 'forge-list--room' : ''}`}>
        {!recipesFiltered.length && (
          <p className="forge-msg">Загрузка каталога снаряжения…</p>
        )}
        {recipesFiltered.map(recipe => {
          const owned      = inventory.find(i=>i.id===recipe.id);
          const levelLocked = maxHeroLevel < recipe.reqLevel;
          const affordable = canAfford(recipe.cost);
          const isEquipped = equipped[recipe.slot]?.id === recipe.id;
          const dcost      = discountedCost(recipe.cost);
          const imgSrc = equipImageSrc(recipe);

          return (
            <div key={recipe.id} className={`forge-card forge-card-${recipe.rarity} ${levelLocked?'forge-card-level-locked':''}`}>
              <div className="forge-card-thumb">
                <EquipSprite
                  src={imgSrc}
                  className="forge-card-img"
                  onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }}
                />
                <span className="forge-card-icon-fallback">{EQUIP_META[recipe.slot].icon}</span>
              </div>
              <div className="forge-card-left">
                <div>
                  <p className="forge-card-name">{recipe.name}</p>
                  <p className="forge-card-rarity" style={{color:RARITY_CRAFT[recipe.rarity].color}}>
                    {RARITY_CRAFT[recipe.rarity].label} · Ур.{recipe.reqLevel}+
                  </p>
                  <p className="forge-card-bonus">
                    {Object.entries(recipe.bonus).map(([k,v])=>`+${v} ${k.toUpperCase()}`).join('  ')}
                  </p>
                  {recipe.special && (
                    <p className="forge-card-special">✦ {formatEquipSpecial(recipe.special)}</p>
                  )}
                  {levelLocked ? (
                    <p className="forge-card-locked-msg">🔒 Нужен герой {recipe.reqLevel} уровня (сейчас макс. {maxHeroLevel})</p>
                  ) : (
                    <p className="forge-card-cost">
                      {Object.entries(dcost).map(([k,v])=>{
                        const icons={wood:'🪵',stone:'🪨',gold:'🪙',crystals:'💎 Алм.'};
                        const has = (resources[k]||0) >= v;
                        const orig = recipe.cost[k];
                        return (
                          <span key={k} style={{color:has?'#6fcf97':'#e05555'}}>
                            {icons[k]}{v}{discount>0 && orig!==v ? <s style={{opacity:0.5,marginLeft:2}}>{orig}</s> : null}{' '}
                          </span>
                        );
                      })}
                    </p>
                  )}
                </div>
              </div>
              <div className="forge-card-actions">
                {isEquipped ? (
                  <button className="btn-tiny forge-btn-unequip" onClick={()=>onUnequip(recipe.slot)}>Снять</button>
                ) : owned ? (
                  <button className="btn-tiny" onClick={()=>onEquip(recipe)}>Надеть</button>
                ) : (
                  <button type="button" className={`btn-tiny ${affordable && !levelLocked ? '' : 'forge-btn-locked'}`}
                    onClick={() => handleCraft(recipe)}>
                    {levelLocked ? 'Закрыто' : affordable ? 'Скрафтовать' : 'Нет ресурсов'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </>
      )}
    </>
  );

  if (embedded) return body;
  return <div className="tab-content">{body}</div>;
}

// ============================================================
//  ГЛАВНАЯ — иммерсивная сцена с тремя героями
// ============================================================
const HOME_BACKGROUNDS = {
  forest: { src: '/images/battle-bg/forest-arena-dark.jpg', icon: '🌲', label: 'Лес' },
  desert: { src: '/images/battle-bg/desert-arena.jpg', icon: '🏜️', label: 'Пустыня' },
  winter: { src: '/images/battle-bg/winter-arena.jpg', icon: '❄️', label: 'Лёд' },
};

const HOME_LEFT_NAV = [
  { key: 'castle', label: 'Замок', img: '/images/ui/hub/hub-castle.png' },
  { key: 'battle', label: 'Арена', img: '/images/ui/hub/hub-arena.png' },
];

const HOME_FLOAT_ACTIONS = [
  { key: 'mines', img: '/images/ui/hub/hub-map.png', label: 'Территории' },
  { key: 'events', img: '/images/ui/hub/hub-events.png', label: 'События' },
  { key: 'mail', img: '/images/ui/hub/hub-mail.png', label: 'Почта' },
];

const HERO_STATUS_IN_SQUAD = 'В отряде';
const HERO_STATUS_CASTLE = 'В замке';

function HubSquadCard({ hero, status, onClick }) {
  const src = hero ? heroPortraitSrc(hero.templateId) : null;
  return (
    <button
      type="button"
      className={`hub-squad-card ${hero ? 'hub-squad-card--filled' : ''}`}
      onClick={onClick}
    >
      <div className="hub-squad-card__frame">
        {hero ? (
          <img
            className="hub-squad-card__avatar hero-bust-crop"
            src={src}
            alt=""
            onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
          />
        ) : (
          <span className="hub-squad-card__empty">＋</span>
        )}
      </div>
      {hero ? (
        <>
          <span className="hub-squad-card__lvl">Ур. {hero.level}</span>
          <span className="hub-squad-card__status">
            <span className="hub-squad-card__status-icon">📍</span>
            {status}
          </span>
        </>
      ) : (
        <span className="hub-squad-card__placeholder">Пусто</span>
      )}
    </button>
  );
}

function CastleHubScreen({
  onNavigate,
  onNavigateTo,
  progressGoals,
  onDailyClaim,
  onQuestClaim,
  claimingQuestId,
  claimingDaily,
  lordLevel,
  lordNick,
  lord,
  lordAvatarSrc,
  resources,
  income,
  heroes,
  activeSquad,
  onOpenMail,
  userId,
  solana,
  onUserUpdate,
}) {
  const xpPercent = Math.min(100, Math.round((lord.xp / lord.xpToNext) * 100));
  const squadHeroes = activeSquad.map((uid) => heroes.find((h) => h.uid === uid) || null);

  function heroStatus(hero) {
    if (activeSquad.includes(hero.uid)) return HERO_STATUS_IN_SQUAD;
    return HERO_STATUS_CASTLE;
  }

  return (
    <div className="castle-hub">
      <div className="castle-hub__bg" aria-hidden />
      <HomeHubAtmosphere />
      <div className="castle-hub__bg-city" aria-hidden />
      <div className="castle-hub__vignette" aria-hidden />

      <WalletConnectChip
        userId={userId}
        solana={solana}
        onUserUpdate={onUserUpdate}
        onOpenProfile={() => onNavigate('profile')}
      />

      <header className="castle-hub__top castle-hub__top--wallet">
        <div className="castle-hub__top-row">
          <LordStrip
            lord={lord}
            lordNick={lordNick}
            xpPercent={xpPercent}
            onAvatarClick={() => onNavigate('profile')}
            avatarSrc={lordAvatarSrc}
          />

          <div className="castle-hub__resources-wrap">
            <ResourceBar resources={resources} income={income} variant="hub" />
          </div>
        </div>

        {progressGoals && (
          <div className="castle-hub__progress-panel">
            <ProgressGoalsPanel
              primary={progressGoals.primary}
              stats={progressGoals.stats}
              onNavigate={(tab, subView) => onNavigateTo(tab, subView)}
              onDailyClaim={onDailyClaim}
              onQuestClaim={onQuestClaim}
              claimingQuestId={claimingQuestId}
              claimingDaily={claimingDaily}
              collapsible
              compact
              narrow
            />
          </div>
        )}
      </header>

      <aside className="castle-hub__squad-panel">
        <p className="castle-hub__squad-title">Отряд</p>
        <div className="castle-hub__squad-slots">
          {[0, 1, 2].map((i) => {
            const hero = squadHeroes[i];
            return (
              <HubSquadCard
                key={i}
                hero={hero}
                status={hero ? heroStatus(hero) : null}
                onClick={() => onNavigate('heroes')}
              />
            );
          })}
        </div>
      </aside>

      <nav className="castle-hub__side-left">
        {HOME_LEFT_NAV.map((b) => (
          <button key={b.key} type="button" className="castle-hub__side-btn" onClick={() => onNavigate(b.key)}>
            <span className="castle-hub__side-icon-wrap">
              <NavIcon src={b.img} alt="" />
            </span>
            <span className="castle-hub__side-label">{b.label}</span>
          </button>
        ))}
      </nav>

      <button type="button" className="castle-hub__title-block" onClick={() => onNavigate('castle')}>
        <h1 className="castle-hub__title">ЭПОХА КРОВИ</h1>
        <p className="castle-hub__subtitle">БИТВА ЗА ЭРАДОРН</p>
        <span className="castle-hub__title-hint">Нажми — управление замком</span>
      </button>

      <div className="castle-hub__float-actions">
        {HOME_FLOAT_ACTIONS.map((action) => (
          <div key={action.key} className="castle-hub__float-wrap">
            <button
              type="button"
              className="castle-hub__float-btn"
              onClick={() => (action.key === 'mail' ? onOpenMail() : onNavigate(action.key))}
              title={action.label}
              aria-label={action.label}
            >
              <span className="castle-hub__float-icon">
                {action.img ? <NavIcon src={action.img} alt="" /> : action.icon}
              </span>
            </button>
            <span className="castle-hub__float-caption">{action.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================
//  НИЖНЯЯ НАВИГАЦИЯ
// ============================================================
const NAV_TABS = [
  { key: 'chest', label: 'Сундук', img: '/images/ui/nav/nav-chest.png' },
  { key: 'heroes', label: 'Герои', img: '/images/ui/nav/nav-heroes.png' },
  { key: 'guild', label: 'Альянс', img: '/images/ui/nav/nav-alliance.png' },
  { key: 'backpack', label: 'Рюкзак', img: '/images/ui/nav/nav-backpack.png' },
  { key: 'rating', label: 'Рейтинг', img: '/images/ui/nav/nav-rating.png' },
];

function TabBackBar({ onBack, label = 'На главную' }) {
  return (
    <div className="tab-back-bar">
      <button type="button" className="tab-back-btn" onClick={onBack}>
        <span className="tab-back-btn__chevron" aria-hidden>‹</span>
        <span className="tab-back-btn__text">{label}</span>
      </button>
    </div>
  );
}

function BottomNav({ active, onChange, onSoon, hidden = false }) {
  return (
    <nav className={`bottom-nav ${hidden ? 'bottom-nav--hidden' : ''}`} aria-label="Главное меню">
      {NAV_TABS.map((tab) => (
        <button
          key={tab.key}
          type="button"
          className={`nav-btn ${active === tab.key ? 'nav-btn-active' : ''}`}
          onClick={() => (tab.soon ? onSoon(tab.label) : onChange(tab.key))}
          aria-current={active === tab.key ? 'page' : undefined}
        >
          <span className="nav-btn__icon-wrap">
            <NavIcon src={tab.img} alt="" />
          </span>
          <span className="nav-label">{tab.label}</span>
        </button>
      ))}
    </nav>
  );
}

// ============================================================
//  ЗАМОК — 2x2 сетка без апгрейдов + Маяк героев
// ============================================================
const CASTLE_INFO = {
  kuznitsa: { name: 'Кузница', icon: '🔨', text: 'Скоро здесь появится экипировка героев.' },
  laboratoriya: { name: 'Лаборатория', icon: '🧪', text: 'Исследовательский центр. Скоро здесь будут улучшаться скиллы.' },
  sokrovischnitsa: { name: 'Сокровищница', icon: '💰', text: 'Ваш резервный фонд. Хранилище ресурсов.' },
};

// ============================================================
//  ИНТЕРАКТИВНАЯ КАРТА ЗАМКА
// ============================================================
const MAP_W = 900;  // ширина виртуальной карты
const MAP_H = 680;  // высота виртуальной карты

// Здания на карте: позиции, размеры, действия
const CASTLE_BUILDINGS = [
  {
    id: 'castle_main',
    name: 'Замок',
    sub: 'Твоя крепость',
    icon: '🏰',
    img: '/images/buildings/castle.png',
    x: 330, y: 160, w: 200, h: 180,
    action: null,   // нет отдельного экрана — просто инфо
    glow: 'rgba(246,205,95,0.5)',
    badge: null,
  },
  {
    id: 'altar',
    name: 'Алтарь',
    sub: 'Призыв героев',
    icon: '⚜️',
    img: '/images/buildings/altar.png',
    x: 80, y: 140, w: 150, h: 135,
    action: 'altar',
    glow: 'rgba(178,124,255,0.6)',
    badge: '🔮',
  },
  {
    id: 'market',
    name: 'Рынок',
    sub: 'Торговля ресурсами',
    icon: '🏪',
    img: '/images/buildings/market.png',
    x: 560, y: 130, w: 160, h: 145,
    action: 'shop',
    glow: 'rgba(246,205,95,0.45)',
    badge: '📦',
  },
  {
    id: 'forge',
    name: 'Кузница',
    sub: 'Крафт снаряжения',
    icon: '⚒️',
    img: '/images/buildings/forge.png',
    x: 100, y: 360, w: 155, h: 140,
    action: 'forge',
    glow: 'rgba(255,130,50,0.5)',
    badge: '🔥',
  },
  {
    id: 'academy',
    name: 'Академия',
    sub: 'Ежедневные задания',
    icon: '📜',
    img: '/images/buildings/academy.png',
    x: 570, y: 330, w: 150, h: 135,
    action: 'events',
    glow: 'rgba(90,167,224,0.5)',
    badge: '📜',
  },
  {
    id: 'barracks',
    name: 'Казарма',
    sub: 'Тренировка войск',
    icon: '⚔️',
    img: '/images/buildings/barracks.png',
    x: 340, y: 380, w: 155, h: 140,
    action: 'battle',
    glow: 'rgba(192,57,43,0.5)',
    badge: '⚔️',
  },
  {
    id: 'beacon',
    name: 'Маяк',
    sub: 'Поход героев',
    icon: '🔥',
    img: '/images/buildings/beacon.png',
    x: 730, y: 220, w: 100, h: 100,
    action: 'beacon',
    glow: 'rgba(255,170,50,0.55)',
    badge: null,
  },
];

// Деревья (декорация по периметру)
const TREE_POSITIONS = [
  {x:10,y:50},{x:50,y:20},{x:120,y:10},{x:220,y:5},{x:380,y:0},{x:520,y:8},{x:650,y:15},{x:760,y:10},{x:840,y:30},{x:880,y:80},
  {x:870,y:160},{x:860,y:280},{x:855,y:430},{x:840,y:530},{x:800,y:610},{x:700,y:640},{x:570,y:650},{x:420,y:655},{x:280,y:648},{x:150,y:638},
  {x:40,y:610},{x:10,y:520},{x:5,y:400},{x:8,y:280},{x:12,y:170},
  {x:60,y:80},{x:770,y:60},{x:820,y:350},{x:30,y:460},
];

function CastleMapBuilding({ building, onClick, expeditionReady }) {
  const [pressed, setPressed] = useState(false);
  const isBeacon = building.id === 'beacon';

  return (
    <button
      className={`map-building ${pressed ? 'map-building-pressed' : ''} ${isBeacon && expeditionReady ? 'map-building-ready' : ''}`}
      style={{
        left: building.x, top: building.y,
        width: building.w, height: building.h,
        '--bld-glow': building.glow,
      }}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => { setPressed(false); onClick(building); }}
      onPointerLeave={() => setPressed(false)}
    >
      {/* Тень под зданием */}
      <div className="map-bld-shadow" />

      {/* Изображение здания */}
      <div className="map-bld-img">
        <img
          src={building.img}
          alt={building.name}
          onError={e => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }}
        />
        {/* Fallback если нет картинки */}
        <div className="map-bld-fallback" style={{ display: 'none' }}>
          <span>{building.icon}</span>
        </div>
      </div>

      {/* Бейдж действия */}
      {building.badge && (
        <div className="map-bld-badge">{building.badge}</div>
      )}

      {/* Надпись */}
      <div className="map-bld-label">
        <span className="map-bld-name">{building.name}</span>
      </div>

      {/* Пульс если экспедиция готова */}
      {isBeacon && expeditionReady && (
        <div className="map-bld-pulse" />
      )}
    </button>
  );
}

// ============================================================
//  ЗАМОК — Улучшения зданий + Витрина существ
// ============================================================

// Здания которые можно прокачивать в замке
const CASTLE_UPGRADES = [
  {
    id: 'kazarma', icon: '⚔️', name: 'Казарма',
    desc: 'HP и атака героев в бою',
    bonus: (lvl) => `+${lvl * 5}% HP, +${lvl * 3}% ATK`,
    resource: 'gold',
    color: '#c0392b',
  },
  {
    id: 'kuznitsa', icon: '⚒️', name: 'Кузница',
    desc: 'Снижает стоимость крафта снаряжения',
    bonus: (lvl) => `-${Math.min(lvl * 4, 60)}% стоимость крафта`,
    resource: 'wood',
    color: '#e67e22',
  },
  {
    id: 'akademiya', icon: '📜', name: 'Академия',
    desc: 'Ускоряет получение опыта',
    bonus: (lvl) => `+${lvl * 6}% опыт Лорда`,
    resource: 'gold',
    color: '#2980b9',
  },
  {
    id: 'sokrovischnitsa', icon: '💰', name: 'Сокровищница',
    desc: 'Увеличивает лимит золота и доход',
    bonus: (lvl) => `Лимит +${lvl * 500}🪙, доход +${lvl * 0.3}/с`,
    resource: 'stone',
    color: '#f39c12',
  },
  {
    id: 'laboratoriya', icon: '🧪', name: 'Лаборатория',
    desc: 'Ускоряет прокачку навыков героев',
    bonus: (lvl) => `-${Math.min(lvl * 4, 60)}% стоимость навыков`,
    resource: 'crystals',
    color: '#8e44ad',
  },
  {
    id: 'arena', icon: '🏟️', name: 'Арена',
    desc: 'Бонус в PvP боях',
    bonus: (lvl) => `+${lvl * 4}% урон в PvP`,
    resource: 'gold',
    color: '#c0392b',
  },
];

// Слоты витрины: тип → какой стат героя усиливает буст
const DISPLAY_SLOTS = [
  { id: 'slot_str',  icon: '💪', name: 'Сила воинов',   boost: 'str', desc: 'Увеличивает ATK отряда',      color: '#e05555' },
  { id: 'slot_int',  icon: '🧠', name: 'Мудрость магов', boost: 'int', desc: 'Увеличивает магический урон', color: '#7b7bff' },
  { id: 'slot_sta',  icon: '❤️', name: 'Железная воля', boost: 'sta', desc: 'Увеличивает HP отряда',        color: '#55b855' },
  { id: 'slot_agi',  icon: '🦵', name: 'Скорость',       boost: 'agi', desc: 'Ускоряет экспедиции',         color: '#e0b040' },
  { id: 'slot_prod', icon: '⚙️', name: 'Производство',   boost: 'acc', desc: 'Бонус к добыче ресурсов',     color: '#40c0e0' },
  { id: 'slot_def',  icon: '🛡️', name: 'Страж',          boost: 'sta', desc: 'Снижает урон в бою на %',     color: '#9aa3ad' },
];

function QueueTimer({ finishAt, label, onSpeedup, resources }) {
  const [secLeft, setSecLeft] = useState(Math.max(0, Math.round((finishAt - Date.now())/1000)));

  useEffect(() => {
    const t = setInterval(() => {
      setSecLeft(Math.max(0, Math.round((finishAt - Date.now())/1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [finishAt]);

  const h = Math.floor(secLeft / 3600);
  const m = Math.floor((secLeft % 3600) / 60);
  const s = secLeft % 60;
  const timeLabel = h > 0 ? `${h}ч ${m}м` : m > 0 ? `${m}м ${s}с` : `${s}с`;
  const speedupCost = Math.max(5, Math.ceil(secLeft / 60) * 2);

  return (
    <div className="queue-timer">
      <div className="queue-timer-info">
        <span className="queue-timer-label">⏳ {label}</span>
        <span className="queue-timer-time">{secLeft > 0 ? timeLabel : 'Готово!'}</span>
      </div>
      {secLeft > 0 && (
        <button className="queue-speedup-btn" disabled={(resources.crystals||0) < speedupCost} onClick={onSpeedup}>
          ⚡ Ускорить за {speedupCost} 💎
        </button>
      )}
    </div>
  );
}

function CastleUpgradesSection({ buildings, resources, onUpgrade, castleLevel, constructionDiscount, constructionQueue, onSpeedupConstruction, onGoCastleUpgrade }) {
  const castleCap = (castleLevel || 1) * 4;

  return (
    <div className="cu-list">
      {constructionQueue?.type === 'building' && (
        <QueueTimer
          finishAt={constructionQueue.finishAt}
          label={`Стройка: ${CASTLE_UPGRADES.find(u=>u.id===constructionQueue.key)?.name || constructionQueue.key}`}
          onSpeedup={onSpeedupConstruction}
          resources={resources}
        />
      )}
      {constructionQueue?.type === 'castle' && (
        <p className="cds-hint">🏰 Замок сейчас прокачивается — стройка зданий недоступна</p>
      )}
      {CASTLE_UPGRADES.map(upg => {
        const lvl  = buildings[upg.id]?.level || 1;
        const rawCost = buildingUpgradeCostDisplay(lvl);
        const cost = Math.round(rawCost * (1 - (constructionDiscount || 0)));
        const maxed = lvl >= 20;
        const gated = lvl >= castleCap;
        const busy  = !!constructionQueue;
        const canAfford = !gated && !busy && (resources[upg.resource] || 0) >= cost;

        return (
          <div key={upg.id} className="cu-card" style={{ '--cu-color': upg.color }}>
            <div className="cu-card-left">
              <div className="cu-icon-wrap">
                <span className="cu-icon">{upg.icon}</span>
                <span className="cu-lvl-badge">Ур.{lvl}</span>
              </div>
              <div className="cu-info">
                <p className="cu-name">{upg.name}</p>
                <p className="cu-desc">{upg.desc}</p>
                <p className="cu-bonus">{upg.bonus(lvl)}</p>
              </div>
            </div>
            <div className="cu-right">
              {/* Прогресс-бар уровня */}
              <div className="cu-progress">
                <div className="cu-progress-fill" style={{ width:`${(lvl/20)*100}%`, background: upg.color }} />
              </div>
              {maxed ? (
                <span className="cu-maxed">МАКС</span>
              ) : gated ? (
                <button
                  type="button"
                  className="cu-gated cu-gated-btn"
                  onClick={() => onGoCastleUpgrade?.(requiredCastleLevelForBuilding(lvl))}
                >
                  🔒 Замок {requiredCastleLevelForBuilding(lvl)} ур. →
                </button>
              ) : (
                <button
                  className={`cu-btn ${canAfford ? 'cu-btn-active' : 'cu-btn-locked'}`}
                  onClick={() => canAfford && onUpgrade(upg.id)}
                  disabled={!canAfford}
                >
                  <NavIcon src={RES_ICON_PATHS[upg.resource]} alt="" className="cu-btn__res-icon" />
                  {fmt(cost)}
                  {constructionDiscount > 0 && rawCost !== cost && (
                    <s className="cu-cost-orig"> {fmt(rawCost)}</s>
                  )}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CastleDisplaySection({ heroes, displaySlots, onAssign, castleLevel }) {
  const [pickingSlot, setPickingSlot] = useState(null);
  const unlockedCount = Math.min(DISPLAY_SLOTS.length, 2 + (castleLevel - 1) * 2); // 2 слота за уровень замка

  function getBoostValue(slotDef, heroUid) {
    if (!heroUid) return 0;
    const hero = heroes.find(h => h.uid === heroUid);
    if (!hero) return 0;
    const stat = (hero.stats || {})[slotDef.boost] || 0;
    return Math.floor(stat / 3); // усилено — раньше было /8, слоты теперь ощутимо мощнее
  }

  return (
    <div className="cds-wrap">
      <p className="cds-hint">Поставь героев в слоты — они дадут постоянные бонусы всему замку</p>

      <div className="cds-grid">
        {DISPLAY_SLOTS.map((slot, idx) => {
          const isLocked     = idx >= unlockedCount;
          const assignedUid  = displaySlots[slot.id] || null;
          const assignedHero = heroes.find(h => h.uid === assignedUid);
          const boostVal     = getBoostValue(slot, assignedUid);
          const local        = assignedHero ? (HERO_LOCAL[assignedHero.templateId] || {}) : null;
          const portrait     = local?.portrait || null;

          if (isLocked) {
            return (
              <div key={slot.id} className="cds-slot cds-slot-locked">
                <span className="cds-slot-lock-icon">🔒</span>
                <p className="cds-slot-name">Замок {requiredCastleLevelForDisplaySlot(idx)} ур.</p>
              </div>
            );
          }

          return (
            <button
              key={slot.id}
              className={`cds-slot ${assignedHero ? 'cds-slot-filled' : 'cds-slot-empty'}`}
              style={{ '--slot-color': slot.color }}
              onClick={() => setPickingSlot(slot.id)}
            >
              {/* Иконка типа буста */}
              <div className="cds-slot-type">
                <span>{slot.icon}</span>
              </div>

              {/* Портрет или пустое */}
              <div className="cds-slot-portrait">
                {assignedHero ? (
                  portrait
                    ? <img src={portrait} alt={assignedHero.name} />
                    : <span className="cds-slot-emoji">{local?.element || '⚔️'}</span>
                ) : (
                  <span className="cds-slot-plus">＋</span>
                )}
              </div>

              {/* Инфо */}
              <p className="cds-slot-name">
                {assignedHero ? assignedHero.name.split(' ')[0] : slot.name}
              </p>
              <p className="cds-slot-desc">
                {assignedHero
                  ? <span style={{color: slot.color}}>+{boostVal}% {slot.desc}</span>
                  : <span style={{opacity:0.5}}>{slot.desc}</span>
                }
              </p>
            </button>
          );
        })}
      </div>

      {/* Итоговые бонусы */}
      {Object.values(displaySlots).some(Boolean) && (
        <div className="cds-total">
          <p className="cds-total-title">⚡ Активные бонусы замка</p>
          {DISPLAY_SLOTS.map(slot => {
            const val = getBoostValue(slot, displaySlots[slot.id]);
            if (!val) return null;
            return (
              <div key={slot.id} className="cds-total-row">
                <span>{slot.icon} {slot.name}</span>
                <span style={{color:slot.color}}>+{val}% {slot.desc}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Пикер героя */}
      {pickingSlot !== null && (
        <div className="sheet-overlay" onClick={() => setPickingSlot(null)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-handle" />
            <h3 style={{fontFamily:'Cinzel',color:'var(--gold-bright)',margin:'0 0 6px'}}>
              {DISPLAY_SLOTS.find(s=>s.id===pickingSlot)?.icon} Выбери героя для витрины
            </h3>
            <p style={{fontSize:11,color:'var(--text-dim)',margin:'0 0 12px'}}>
              {DISPLAY_SLOTS.find(s=>s.id===pickingSlot)?.desc}
            </p>
            <div className="heroes-grid" style={{maxHeight:'55vh',overflowY:'auto'}}>
              <button className="hero-card" style={{justifyContent:'center',alignItems:'center',minHeight:70}}
                onClick={() => { onAssign(pickingSlot, null); setPickingSlot(null); }}>
                <span style={{fontSize:20}}>✕ Убрать</span>
              </button>
              {[...heroes].sort((a,b) => {
                const slot = DISPLAY_SLOTS.find(s=>s.id===pickingSlot);
                return (b.stats?.[slot?.boost]||0) - (a.stats?.[slot?.boost]||0);
              }).map(h => {
                const slot  = DISPLAY_SLOTS.find(s=>s.id===pickingSlot);
                const boost = Math.floor(((h.stats?.[slot?.boost]||0)/8));
                return (
                  <HeroCard key={h.uid} hero={h}
                    selected={Object.values(displaySlots).includes(h.uid)}
                    onClick={() => { onAssign(pickingSlot, h.uid); setPickingSlot(null); }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
//  ИССЛЕДОВАТЕЛЬСКИЙ ИНСТИТУТ
// ============================================================
function AmuletsSection({ userId, resources, onUserUpdate, lordLevel }) {
  const [data, setData] = useState(null);
  const [msg, setMsg]   = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/amulets/list/${userId}`);
      setData(d);
    } catch (e) { setMsg(e.message); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function handleUpgrade(amuletId) {
    try {
      const res = await api('/api/amulets/upgrade', { userId, amuletId, lordLevel });
      onUserUpdate(res.user);
      setMsg('✅ Амулет усилен!');
      setTimeout(() => setMsg(''), 1500);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2500); }
  }

  if (!data) return <p className="empty-text">Загрузка…</p>;

  const RES_ICON = { gold:'🪙', wood:'🪵', stone:'🪨', crystals:'💎' };

  return (
    <div className="relics-wrap">
      <p className="cds-hint">Амулеты не дают статы — только боевые способности. Занимают общий пул из {data.maxSlots} мест.</p>
      <p className="amulet-slots-count">Занято мест: {data.slotsUsed} / {data.maxSlots}</p>
      {msg && <p className="forge-msg">{msg}</p>}
      <div className="relics-list">
        {data.amulets.map(a => {
          const locked = a.level === 0 && lordLevel < a.unlockLordLevel;
          const noSlots = a.level === 0 && (data.slotsUsed + a.slots > data.maxSlots);
          return (
            <div key={a.id} className={`relic-card ${locked || noSlots ? 'relic-card-locked' : ''}`}>
              <span className="relic-icon">{a.icon}</span>
              <div className="relic-info">
                <p className="relic-name">
                  {a.name} <span className="institute-tier">Ур.{a.level}/{a.maxLevel}</span>
                  <span className="relic-slot-tag"> · {a.slots} {a.slots===1?'место':'места'}</span>
                </p>
                <p className="relic-desc">{a.level > 0 ? a.desc : 'Ещё не куплен'}</p>
                {a.level >= a.maxLevel && <p className="relic-bonus100">{a.bonusAtMax}</p>}
                {locked && <p className="relic-locked-msg">🔒 Нужен Лорд {a.unlockLordLevel} уровня</p>}
                {!locked && noSlots && <p className="relic-locked-msg">🔒 Не хватает мест ({a.slots} нужно)</p>}
              </div>
              {a.maxed ? (
                <span className="cu-maxed">МАКС</span>
              ) : (
                <button className="btn-tiny" disabled={locked || noSlots || (resources[a.costRes]||0) < a.nextCost}
                  onClick={() => handleUpgrade(a.id)}>
                  {RES_ICON[a.costRes]} {fmt(a.nextCost)}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function InstituteSection({ userId, resources, onUserUpdate, researchQueue, onSpeedupResearch, onGoCastleUpgrade }) {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/research/list/${userId}`);
      setData(d);
    } catch (e) { setMsg(e.message); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!researchQueue) load(); }, [researchQueue]); // после завершения — обновить список

  async function handleUpgrade(nodeId) {
    try {
      const res = await api('/api/research/upgrade', { userId, nodeId });
      onUserUpdate(res.user);
      setMsg('✅ Исследование начато!');
      setTimeout(() => setMsg(''), 1500);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2000); }
  }

  if (!data) return <p className="empty-text">Загрузка…</p>;

  if (!data.unlocked) {
    return (
      <div className="institute-locked">
        <span className="institute-locked-icon">🔬</span>
        <p>Институт откроется на {data.unlockCastleLevel} уровне Замка</p>
        <p className="cds-hint">Улучшайте Замок на главном экране раздела «Замок»</p>
        {onGoCastleUpgrade && (
          <button type="button" className="btn btn-gold institute-locked-btn" onClick={onGoCastleUpgrade}>
            🏰 Улучшить Замок
          </button>
        )}
      </div>
    );
  }

  const RES_ICON = { gold:'🪙', wood:'🪵', stone:'🪨' };

  return (
    <div className="institute-wrap">
      <p className="cds-hint">Постоянные улучшения на всю игру — качаются один раз, работают всегда</p>
      {msg && <p className="forge-msg">{msg}</p>}
      {researchQueue && (
        <QueueTimer
          finishAt={researchQueue.finishAt}
          label={`Исследование: ${data.nodes.find(n=>n.id===researchQueue.nodeId)?.name || researchQueue.nodeId}`}
          onSpeedup={onSpeedupResearch}
          resources={resources}
        />
      )}
      {(data.categories || []).map(cat => {
        const nodesInCat = data.nodes.filter(n => n.category === cat.id);
        if (!nodesInCat.length) return null;
        return (
          <div key={cat.id} className="institute-category">
            <h4 className="institute-category-title">{cat.icon} {cat.name}</h4>
            <div className="institute-list">
              {nodesInCat.map(node => (
                <div key={node.id} className="institute-card">
                  <span className="institute-icon">{node.icon}</span>
                  <div className="institute-info">
                    <p className="institute-name">{node.name} <span className="institute-tier">{node.tier}/{node.maxTier}</span></p>
                    <p className="institute-desc">{node.desc}</p>
                    <p className="institute-effect">Сейчас: +{Math.round(node.currentEffect*100)}%</p>
                  </div>
                  {node.maxed ? (
                    <span className="cu-maxed">МАКС</span>
                  ) : (
                    <button
                      className="btn-tiny"
                      disabled={!!researchQueue || (resources[node.costRes]||0) < node.nextCost}
                      onClick={() => handleUpgrade(node.id)}
                    >
                      {RES_ICON[node.costRes]} {fmt(node.nextCost)}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CastleRoomShell({ titleImg, title, bg, roomKey, onBack, helpTitle, helpChildren, children }) {
  return (
    <div className={`castle-room${roomKey ? ` castle-room--${roomKey}` : ''}`}>
      <div className="castle-room__bg" style={{ backgroundImage: `url(${bg})` }} aria-hidden />
      {roomKey && <TorchFlames preset={roomKey} className="torch-flames--room" />}
      <div className="castle-room__overlay" aria-hidden />
      <div className="castle-room__content">
        <button type="button" className="castle-room__back" onClick={onBack}>‹ Назад в замок</button>
        {title && (
          <TabTitleRow titleImg={titleImg} title={title} helpTitle={helpTitle || title}>
            {helpChildren}
          </TabTitleRow>
        )}
        <div className="castle-room__panel">{children}</div>
      </div>
    </div>
  );
}

function CastleHubTab({
  onOpenRoom,
  onNavigate,
  onStartExpedition,
  onClaimExpedition,
  expedition,
  expeditionTimeLeft,
  castleLevel,
  resources,
  onCastleUpgrade,
  constructionQueue,
}) {
  const castleUpgradeCost = castleUpgradeCostDisplay(castleLevel);
  const castleMaxed = (castleLevel || 1) >= 5;

  function openRoom(room) {
    if (room.navigate) {
      onNavigate(room.navigate);
      return;
    }
    onOpenRoom(room.key);
  }

  return (
    <div className="castle-hub-tab">
      <div className="castle-hub-tab__bg" aria-hidden />
      <HomeHubAtmosphere className="home-hub-atmosphere--tab" />
      <div className="castle-hub-tab__overlay" aria-hidden />
      <div className="castle-hub-tab__content">
        <TabTitleRow titleImg={TAB_ICONS.castle} title="Замок" helpTitle="Замок — комнаты">
          <p>Нажми на комнату — откроется отдельный экран с нужным разделом.</p>
        </TabTitleRow>

        <div className="castle-level-card">
          <div className="castle-level-left">
            <span className="castle-level-icon-wrap">
              <NavIcon src={TAB_ICONS.castle} alt="" className="castle-level-icon-img" />
            </span>
            <div>
              <p className="castle-level-title">Замок {castleLevel || 1} уровня</p>
              <p className="castle-level-sub">Открывает новые улучшения зданий и Витрины</p>
            </div>
          </div>
          {castleMaxed ? (
            <span className="cu-maxed">МАКС</span>
          ) : constructionQueue?.type === 'castle' ? null : (
            <button
              className="btn-tiny castle-level-upgrade-btn"
              disabled={!!constructionQueue || (resources.gold || 0) < castleUpgradeCost}
              onClick={onCastleUpgrade}
            >
              Улучшить · 🪙 {fmt(castleUpgradeCost)}
            </button>
          )}
        </div>

        {expedition.active ? (
          <div className={`castle-expedition-bar ${expedition.ready ? 'ced-ready' : ''}`}>
            <span>🚩 Поход героев</span>
            {expedition.ready
              ? <button className="btn-tiny" type="button" onClick={onClaimExpedition}>Забрать награду</button>
              : <span className="ced-timer">⏱ {expeditionTimeLeft}</span>}
          </div>
        ) : (
          <button type="button" className="castle-expedition-start" onClick={onStartExpedition}>
            🚩 Отправить героев в поход
          </button>
        )}

        <div className="castle-rooms-grid">
          {CASTLE_ROOMS.map((room) => (
            <button key={room.key} type="button" className="castle-room-card" onClick={() => openRoom(room)}>
              <span className="castle-room-card__icon-wrap">
                <NavIcon src={room.img} alt="" className="castle-room-card__icon" />
              </span>
              <span className="castle-room-card__label">{room.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================
//  АЛТАРЬ (внутри Замка, открывается отдельной подвкладкой)
// ============================================================
// ============================================================
//  СБОРНИК ГЕРОЕВ
// ============================================================
const RARITY_LABEL   = { legendary:'Легенд.', gold:'Золотой', purple:'Фиолет.', blue:'Синий', epic:'Эпик', rare:'Редкий', common:'Обычный' };
const RARITY_STARS   = { legendary:5, gold:5, epic:4, purple:4, rare:3, blue:3, common:2 };
const STAT_GROWTH    = { str:2.7, int:3.6, sta:2.43, agi:1.5, acc:1.8 };
const CDX_STAT_MAX   = { str:180, int:180, sta:180, agi:180, acc:180 };
const CDX_STAT_CLR   = { str:'#e05555', int:'#7b7bff', sta:'#55b855', agi:'#e0b040', acc:'#40c0e0' };
const CDX_STAT_ICON  = { str:'💪', int:'🧠', sta:'❤️', agi:'🦵', acc:'🎯' };
const CDX_STAT_NAME  = { str:'СИЛ', int:'ИНТ', sta:'ВЫН', agi:'ЛВК', acc:'ТЧН' };

// ============================================================
//  СПРАВКА — кнопка "?" в углу каждой вкладки с контекстной подсказкой
// ============================================================
function HelpButton({ title, children, className = '' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`help-btn ${className}`.trim()} onClick={() => setOpen(true)} aria-label="Помощь">?</button>
      {open && (
        <div className="help-modal-overlay" onClick={() => setOpen(false)}>
          <div className="help-modal" onClick={e => e.stopPropagation()}>
            <button className="help-modal-close" onClick={() => setOpen(false)}>✕</button>
            <h3 className="help-modal-title">{title}</h3>
            <div className="help-modal-body">{children}</div>
          </div>
        </div>
      )}
    </>
  );
}

// Заголовок вкладки + кнопка справки в одной строке — переиспользуем везде
function TabTitleRow({ icon, titleImg, title, helpTitle, children }) {
  return (
    <div className="tab-title-row">
      <h2 className="tab-title" style={{ margin: 0 }}>
        {titleImg ? (
          <span className="tab-title__icon-wrap">
            <NavIcon src={titleImg} alt="" className="tab-title__icon" />
          </span>
        ) : icon ? (
          <span className="tab-title__emoji">{icon}</span>
        ) : null}
        <span className="tab-title__text">{title}</span>
      </h2>
      <HelpButton title={helpTitle || title}>{children}</HelpButton>
    </div>
  );
}

// Сильные стороны и с кем в отряд по классу героя — для подсказки в Сборнике
const CLASS_SYNERGY = {
  'танк':      { strength: 'Огромный запас HP, тянет удары противников на себя', pairsWith: ['маг','лучник','ассасин'], tip: 'Ставь первым в отряд — прикроет хрупких союзников от урона' },
  'маг':       { strength: 'Бьёт по самым незащищённым целям противника',        pairsWith: ['танк'],                   tip: 'Без прикрытия гибнет быстро — держи рядом Танка' },
  'лучник':    { strength: 'Добивает противников с наименьшим остатком HP',      pairsWith: ['танк','маг'],             tip: 'Раскрывается во второй половине боя, когда враги уже ослаблены' },
  'ассасин':   { strength: 'Высокий шанс крита, фокусит ослабленных врагов',     pairsWith: ['танк','маг'],             tip: 'Лучший напарник — Танк, отвлекающий на себя внимание' },
  'конница':   { strength: 'Высокая Ловкость — часто бьёт первым в раунде',      pairsWith: ['маг','лучник'],           tip: 'Открывает бой раньше остальных, задаёт темп' },
  'универсал': { strength: 'Сбалансированные статы без явных слабостей',        pairsWith: ['любой класс'],            tip: 'Хорошо закрывает любую недостающую роль в отряде' },
  'атакер':    { strength: 'Высокий урон в прямом столкновении',                 pairsWith: ['танк'],                   tip: 'Нуждается в прикрытии, чтобы успеть реализовать урон' },
};

function catalogHeroPortrait(hero) {
  if (!hero) return null;
  const local = HERO_LOCAL[hero.templateId] || {};
  return local.portrait || hero.image || null;
}

function CodexDetail({ hero, onClose }) {
  const rarity     = hero.rarity || 'common';
  const starCount  = RARITY_STARS[rarity] || 3;
  const isLegendary = rarity === 'legendary';

  // Фазы анимации для легендарных:
  // 0=shake  1=flash  2=reveal  3=done
  const [phase, setPhase] = useState(isLegendary ? 0 : 3);

  useEffect(() => {
    if (!isLegendary) return;
    // вибрация устройства
    if (navigator.vibrate) navigator.vibrate([80, 40, 80, 40, 120]);

    const t1 = setTimeout(() => setPhase(1), 600);   // shake → flash
    const t2 = setTimeout(() => setPhase(2), 1100);  // flash → reveal
    const t3 = setTimeout(() => setPhase(3), 1650);  // reveal → done
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [isLegendary]);

  return (
    <div
      className={`codex-overlay ${isLegendary && phase < 3 ? 'codex-overlay-anim' : ''}`}
      onClick={phase >= 3 ? onClose : undefined}
    >
      {/* ── Легендарная анимация: вспышка / частицы ── */}
      {isLegendary && phase === 1 && <div className="legend-flash" />}
      {isLegendary && phase >= 1 && phase < 3 && (
        <div className="legend-particles">
          {Array.from({ length: 18 }, (_, i) => (
            <span key={i} className="legend-particle"
              style={{ '--angle': `${i * 20}deg`, '--delay': `${(i % 6) * 0.06}s` }} />
          ))}
        </div>
      )}

      <div
        className={[
          `codex-detail codex-detail-${rarity}`,
          isLegendary && phase === 0 ? 'codex-shake' : '',
          isLegendary && phase === 1 ? 'codex-whitein' : '',
          isLegendary && phase === 2 ? 'codex-emerge' : '',
        ].filter(Boolean).join(' ')}
        onClick={e => e.stopPropagation()}
      >
        <button className="codex-close" onClick={onClose}>✕</button>
        {phase >= 3 && (
          <div className="codex-help-anchor">
            <HelpButton title={`${hero.name} — сильные стороны`}>
              {(() => {
                const syn = CLASS_SYNERGY[hero.class] || null;
                if (!syn) return <p>Информация о синергии для этого класса пока не заполнена.</p>;
                return (
                  <>
                    <p><b>Класс:</b> {hero.class}{hero.role ? ` (${hero.role})` : ''}</p>
                    <p><b>Сильная сторона:</b> {syn.strength}</p>
                    <p><b>Хорошо в отряде с:</b> {syn.pairsWith.join(', ')}</p>
                    <p><b>Совет:</b> {syn.tip}</p>
                  </>
                );
              })()}
            </HelpButton>
          </div>
        )}

        {/* Красная полоса "ЛЕГЕНДАРНЫЙ" для легендарных */}
        {isLegendary && phase >= 2 && (
          <div className="legend-tag">
            <span>⚡</span> ЛЕГЕНДАРНЫЙ <span>⚡</span>
          </div>
        )}

        <div className={`codex-dheader ${isLegendary && phase < 3 ? 'opacity-0' : ''}`}>
          <h3 className="codex-dname">{hero.name}</h3>
          <div className="codex-dstars">
            {[1,2,3,4,5].map(i => (
              <span
                key={i}
                className={i <= starCount ? 'cdx-star cdx-star-on' : 'cdx-star cdx-star-off'}
                style={isLegendary && phase >= 3 ? { animationDelay: `${i * 0.1}s` } : {}}
              >★</span>
            ))}
          </div>
        </div>

        <div className="codex-portrait-row">
          <div className={`codex-portrait codex-portrait-${rarity} ${isLegendary && phase === 2 ? 'portrait-emerge' : ''}`}>
            {catalogHeroPortrait(hero)
              ? <img src={catalogHeroPortrait(hero)} alt={hero.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
              : <span className="codex-portrait-ph">{hero.element || '⚔️'}</span>
            }
            {isLegendary && <div className="portrait-glow-ring" />}
          </div>
          <div className="codex-badges">
            {hero.element && <span className="cdx-badge cdx-badge-elem">{hero.element} {hero.elementLabel}</span>}
            {hero.class   && <span className="cdx-badge cdx-badge-class">⚔️ {hero.class}</span>}
            {hero.role    && <span className="cdx-badge cdx-badge-role">🛡️ {hero.role}</span>}
            <span className={`cdx-badge cdx-rarity-${rarity}`}>✦ {RARITY_LABEL[rarity]}</span>
          </div>
        </div>

        <div className="codex-skill-icons">
          {(hero.skills || []).map((s,i) => {
            const locked = s.unlockLevel > 1;
            return (
              <div key={i}
                className={`cdx-skill-slot ${locked ? 'cdx-skill-locked' : ''}`}
                style={isLegendary && phase >= 3 ? { animationDelay: `${i * 0.08}s` } : {}}
              >
                <SkillIcon skill={s} locked={locked} size="sm" showLevel={locked ? null : 1} />
              </div>
            );
          })}
        </div>

        <div className="codex-stats">
          {Object.entries(hero.stats || {}).map(([k,v]) => (
            <div key={k} className="cdx-stat-row">
              <span className="cdx-stat-icon">{CDX_STAT_ICON[k]}</span>
              <span className="cdx-stat-name">{CDX_STAT_NAME[k] || k}</span>
              <div className="cdx-stat-track">
                <div className="cdx-stat-fill"
                  style={{ width:`${Math.min(100,Math.round(v/CDX_STAT_MAX[k]*100))}%`, background:CDX_STAT_CLR[k] }} />
              </div>
              <span className="cdx-stat-val" style={{ color:CDX_STAT_CLR[k] }}>
                {v}<span className="cdx-stat-growth"> +{STAT_GROWTH[k]||1.5}</span>
              </span>
            </div>
          ))}
        </div>

        <div className="codex-skill-desc">
          <p className="cdx-section">Навыки</p>
          {(hero.skills || []).map((s,i) => (
            <div key={i} className={`cdx-sdesc-row ${s.unlockLevel>1?'cdx-sdesc-locked':''}`}>
              <SkillIcon skill={s} locked={s.unlockLevel > 1} size="md" className="cdx-sdesc-icon-wrap" />
              <div>
                <p className="cdx-sdesc-name">
                  {s.name}
                  {s.unlockLevel>1 && <span className="cdx-unlock"> (ур. {s.unlockLevel})</span>}
                </p>
                <p className="cdx-sdesc-text">{s.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CodexCard({ hero, onClick, locked = false }) {
  const rarity    = hero.rarity || 'common';
  const starCount = RARITY_STARS[rarity] || 3;
  const portrait  = catalogHeroPortrait(hero);
  return (
    <button
      type="button"
      className={`cdx-card cdx-card-${rarity} ${locked ? 'cdx-card--locked' : ''}`}
      onClick={() => !locked && onClick(hero)}
      disabled={locked}
    >
      <div className="cdx-card-img">
        {portrait ? (
          <>
            <img src={portrait} alt={locked ? '' : hero.name} className={locked ? 'cdx-card-img__photo--locked' : ''} />
            {locked && <span className="cdx-card-locked-overlay" aria-hidden>???</span>}
          </>
        ) : (
          <span className="cdx-card-ph">{hero.element || '⚔️'}</span>
        )}
        {hero.element && <span className="cdx-card-element">{hero.element}</span>}
      </div>
      <div className="cdx-card-foot">
        <p className="cdx-card-name">{locked ? 'Не открыт' : hero.name}</p>
        {!locked && (
          <>
            <div className="cdx-card-stars">
              {[1,2,3,4,5].map(i => <span key={i} className={i<=starCount?'cstar cstar-on':'cstar cstar-off'}>★</span>)}
            </div>
            {hero.role && <p className="cdx-card-role">{hero.role}</p>}
          </>
        )}
      </div>
    </button>
  );
}

const CODEX_FILTERS = [
  { key:'all', label:'Все' },
  { key:'legendary', label:'⭐ Легенд.' },
  { key:'gold', label:'🟡 Золот.' },
  { key:'purple', label:'🟣 Фиол.' },
  { key:'blue', label:'🔵 Синие' },
];

function HeroCodex({ ownedTemplateIds = new Set() }) {
  const [filter, setFilter]     = useState('all');
  const [selected, setSelected] = useState(null);
  const list = filter === 'all' ? HEROES_CATALOG : HEROES_CATALOG.filter(h => h.rarity === filter);
  const ownedCount = HEROES_CATALOG.filter((h) => ownedTemplateIds.has(h.templateId)).length;
  return (
    <div className="codex-wrap">
      <div className="codex-title-row">
        <p className="codex-count" style={{margin:0}}>{ownedCount} / {HEROES_CATALOG.length} героев</p>
        <HelpButton title="Сборник героев">
          <p>Нажми на карточку героя, чтобы открыть его страницу.</p>
          <p>Там, рядом с крестиком закрытия — своя кнопка «?» с сильными сторонами героя и подсказкой, с кем ставить его в отряд.</p>
        </HelpButton>
      </div>
      <div className="codex-filter-row">
        {CODEX_FILTERS.map(f => (
          <button key={f.key} className={`cdx-filter-btn ${filter===f.key?'cdx-filter-active':''}`}
            onClick={() => setFilter(f.key)}>{f.label}</button>
        ))}
      </div>
      <div className="codex-grid">
        {list.map(h => (
          <CodexCard
            key={h.id}
            hero={h}
            locked={!ownedTemplateIds.has(h.templateId)}
            onClick={setSelected}
          />
        ))}
      </div>
      {selected && ownedTemplateIds.has(selected.templateId) && createPortal(
        <CodexDetail hero={selected} onClose={() => setSelected(null)} />,
        document.body
      )}
    </div>
  );
}

function AltarSummonButton({ count, resources, onSummon, busy }) {
  const costs = count === 10 ? SUMMON_COST.multi : SUMMON_COST.single;
  const cards = resources?.summonCards || 0;
  const crystals = resources?.crystals || 0;
  const useCards = cards >= costs.cards;
  const canAfford = useCards ? true : crystals >= costs.crystals;
  const label = count === 10 ? 'Призвать ×10' : 'Призвать';

  return (
    <button
      type="button"
      data-tutorial={count === 1 ? 'summon' : undefined}
      className={`altar-summon-btn ${count === 10 ? 'altar-summon-btn--multi' : ''} ${!canAfford ? 'altar-summon-btn--disabled' : ''}`}
      disabled={busy || !canAfford}
      onClick={() => onSummon(count)}
    >
      <span className="altar-summon-btn__label">{label}</span>
      <span className="altar-summon-btn__cost">
        {useCards ? (
          <>
            <img src={RES_ICON_PATHS.summonCards} alt="" className="altar-summon-btn__icon" />
            <span>{cards}/{costs.cards}</span>
          </>
        ) : (
          <>
            <span className="altar-summon-btn__gem">💎</span>
            <span>{crystals}/{costs.crystals}</span>
          </>
        )}
      </span>
    </button>
  );
}

function AltarPanel({ onSummon, onBack, lastPulls, onDismissPulls, resources, summonPity = 0, heroes = [] }) {
  const [altarTab, setAltarTab] = useState('summon');
  const [busy, setBusy] = useState(false);
  const ownedTemplateIds = useMemo(() => new Set((heroes || []).map((h) => h.templateId)), [heroes]);
  const pityLeft = Math.max(0, SUMMON_PITY_MAX - (summonPity % SUMMON_PITY_MAX));
  const pityPct = Math.min(100, Math.round(((summonPity % SUMMON_PITY_MAX) / SUMMON_PITY_MAX) * 100));

  async function handleSummon(count) {
    setBusy(true);
    try {
      await onSummon(count);
    } finally {
      setBusy(false);
    }
  }

  if (lastPulls && lastPulls.length > 0) {
    return (
      <div className="altar-screen altar-screen--reveal">
        <SummonReveal pulls={lastPulls} title="Результат призыва" onDone={onDismissPulls}
          onAgain={() => handleSummon(lastPulls.length)} />
      </div>
    );
  }

  return (
    <div className="altar-screen">
      <div className="altar-screen__backdrop" aria-hidden="true">
        <TorchFlames preset="altar" />
      </div>

      <div className="altar-screen__content">
        <div className="altar-screen__header">
          <button type="button" className="altar-screen__back" onClick={onBack}>‹</button>
          <h2 className="altar-screen__title">Призыв</h2>
          <div className="altar-screen__wallet">
            <div className="altar-wallet-chip" title="Карты призыва">
              <img src={RES_ICON_PATHS.summonCards} alt="" />
              <span>{resources?.summonCards || 0}</span>
            </div>
            <div className="altar-wallet-chip" title="Алмазы">
              <img src={RES_ICON_PATHS.crystals} alt="" onError={(e) => { e.target.outerHTML = '💎'; }} />
              <span>{resources?.crystals || 0}</span>
            </div>
          </div>
          <HelpButton title="Алтарь — призыв героев" className="help-btn--on-dark">
            <p>Сначала тратятся <b>карты призыва</b>, если их хватит. Иначе — <b>алмазы</b>.</p>
            <p>×10 выгоднее: 900 алмазов вместо 1000 за десять попыток.</p>
            <p>Дубликат героя идёт в рюкзак — слей карты на странице героя, чтобы поднять звезду.</p>
            <p><b>Шансы за один призыв:</b></p>
            <p>🔴 Легендарный — 3%<br/>🟣 Эпический — 15%<br/>🔵 Редкий — 27%<br/>⚪ Обычный — 55%</p>
            <p>Каждые <b>{SUMMON_PITY_MAX}</b> призывов — гарантированный легендарный герой.</p>
          </HelpButton>
        </div>

        <div className="altar-tabs altar-tabs--compact">
          <button type="button" className={`altar-tab-btn altar-tab-btn--img ${altarTab === 'summon' ? 'altar-tab-active' : ''}`}
            onClick={() => setAltarTab('summon')}>
            <NavIcon src={TAB_ICONS.altar} alt="" className="altar-tab-btn__icon" />
            <span>Призыв</span>
          </button>
          <button type="button" className={`altar-tab-btn altar-tab-btn--img ${altarTab === 'codex' ? 'altar-tab-active' : ''}`}
            onClick={() => setAltarTab('codex')}>
            <NavIcon src="/images/ui/heroes-codex-book.png" alt="" className="altar-tab-btn__icon" />
            <span>Сборник</span>
          </button>
        </div>

        {altarTab === 'summon' ? (
          <>
            <div className="altar-portrait">
              <div className="altar-portrait__frame">
                <img src={ALTAR_PORTRAIT} alt="" className="altar-portrait__img" draggable={false} />
                <div className="altar-portrait__shine" aria-hidden="true" />
              </div>
            </div>

            <div className="altar-pity">
              <div className="altar-pity__bar">
                <div className="altar-pity__fill" style={{ width: `${Math.max(pityPct, pityPct > 0 ? 3 : 0)}%` }} />
                <span className="altar-pity__chest">🎁</span>
              </div>
              <span className="altar-pity__label">{summonPity % SUMMON_PITY_MAX}/{SUMMON_PITY_MAX}</span>
            </div>

            <div className="altar-guarantee">
              <p className="altar-guarantee__main">
                {pityLeft <= 1
                  ? 'Следующий призыв — гарантированный легендарный герой!'
                  : <>Накоплено <b>{SUMMON_PITY_MAX}</b> призывов — гарантированный легендарный герой</>}
              </p>
              {pityLeft > 1 && (
                <p className="altar-guarantee__sub">
                  Ещё {pityLeft} {pityLeft < 5 ? 'призыва' : 'призывов'} до гарантии
                </p>
              )}
            </div>

            <div className="altar-summon-row">
              <AltarSummonButton count={1} resources={resources} onSummon={handleSummon} busy={busy} />
              <AltarSummonButton count={10} resources={resources} onSummon={handleSummon} busy={busy} />
            </div>
          </>
        ) : (
          <div className="altar-codex-wrap">
            <HeroCodex ownedTemplateIds={ownedTemplateIds} />
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================
//  ГЕРОИ
// ============================================================
const STAT_MAX = { str: 130, int: 130, sta: 120, agi: 120, acc: 120 };
const STAT_COLOR = { str: '#e05555', int: '#7b7bff', sta: '#55b855', agi: '#e0b040', acc: '#40c0e0' };

function StatBar({ label, value, max, color }) {
  const pct = Math.min(100, Math.round((value / max) * 100));
  return (
    <div className="stat-bar-row">
      <span className="stat-bar-label">{label}</span>
      <div className="stat-bar-track">
        <div className="stat-bar-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="stat-bar-value" style={{ color }}>{value}</span>
    </div>
  );
}

function StarUpSection({ hero, heroDust, onStarUp, backpackCount, onFuse }) {
  if (hero.stars >= hero.maxStars) {
    return <p className="empty-text" style={{margin:'0 0 14px'}}>⭐ Максимум звёзд достигнут</p>;
  }
  const isCommonOrRare = hero.maxStars <= 5;
  const needCards = hero.stars + 1;
  const haveCards = backpackCount || 0;
  const canFuse   = haveCards >= needCards;

  return (
    <div className="star-up-wrap">
      {/* Слияние — основной путь для всех героев */}
      <div className="star-up-card">
        <div className="star-up-left">
          <span className="star-up-icon">🧩</span>
          <div>
            <p className="star-up-title">Слияние: {haveCards}/{needCards} карт героя</p>
            <p className="star-up-sub">Следующая звезда: {hero.stars}★ → {hero.stars+1}★</p>
          </div>
        </div>
        <button className="btn-tiny" disabled={!canFuse} onClick={() => onFuse(hero.uid)}>
          Слить ({needCards})
        </button>
      </div>

      {/* Пыль — запасной путь только для обычных/редких героев */}
      {isCommonOrRare && (() => {
        const rarityMult = hero.maxStars >= 5 ? 3 : hero.maxStars >= 4 ? 2 : 1;
        const cost = 200 * hero.stars * rarityMult;
        const canAfford = heroDust >= cost;
        return (
          <div className="star-up-card">
            <div className="star-up-left">
              <span className="star-up-icon">🧪</span>
              <div>
                <p className="star-up-title">Или Пыль Героев: {fmt(heroDust)}</p>
                <p className="star-up-sub">Запасной путь — только для обычных и редких</p>
              </div>
            </div>
            <button className="btn-tiny" disabled={!canAfford} onClick={() => onStarUp(hero.uid)}>
              Улучшить за {cost}
            </button>
          </div>
        );
      })()}
    </div>
  );
}

function ExpertiseSection({ hero, onAllocate, onReset }) {
  const STAT_META = [
    { key:'str', icon:'💪', label:'Сила' },
    { key:'int', icon:'🧠', label:'Интеллект' },
    { key:'sta', icon:'❤️', label:'Выносливость' },
    { key:'agi', icon:'🦵', label:'Ловкость' },
    { key:'acc', icon:'🎯', label:'Точность' },
  ];
  const expertise = hero.expertise || { str:0, int:0, sta:0, agi:0, acc:0 };
  const earned = Math.floor(hero.level / 5);
  const spent  = Object.values(expertise).reduce((s,v)=>s+v, 0);
  const available = earned - spent;

  return (
    <div className="expertise-wrap">
      <div className="expertise-header">
        <span>Очков доступно: <b style={{color: available>0 ? '#6fcf97' : 'var(--text-dim)'}}>{available}</b> (по 1 за каждые 5 уровней)</span>
        {spent > 0 && (
          <button className="btn-tiny" onClick={() => onReset(hero.uid)}>Сбросить ({spent*40} 💎)</button>
        )}
      </div>
      <div className="expertise-grid">
        {STAT_META.map(s => (
          <div key={s.key} className="expertise-row">
            <span className="expertise-icon">{s.icon}</span>
            <span className="expertise-label">{s.label}</span>
            <span className="expertise-points">{expertise[s.key]} очк. (+{expertise[s.key]*3}%)</span>
            <button className="expertise-plus" disabled={available<=0} onClick={() => onAllocate(hero.uid, s.key)}>＋</button>
          </div>
        ))}
      </div>
    </div>
  );
}

function BackpackTab({ backpackGrid, backpackSlots, backpackUsed, resources, onExpand, equipmentCatalog }) {
  const [selected, setSelected] = useState(null);
  const slots = filterBackpackGearGrid(backpackGrid);
  const expandCost = Math.round(750 * Math.pow(1.18, Math.max(0, Math.round((backpackSlots - 40) / 10))));
  const used = backpackUsed ?? slots.filter(Boolean).length;

  const displayCtx = { heroesCatalog: HEROES_CATALOG, heroLocal: HERO_LOCAL, equipmentCatalog };
  const selectedDisplay = selected && selected.type !== 'card' && selected.type !== 'summon'
    ? resolveBackpackItemDisplay(selected, displayCtx)
    : null;

  return (
    <div className="backpack-tab">
      <div className="backpack-tab__stage">
        <header className="backpack-tab__header">
          <h1 className="backpack-tab__title">🎒 Рюкзак</h1>
          <p className="backpack-tab__slots">Снаряжение: {used} / {backpackSlots}</p>
          <button
            type="button"
            className="btn-tiny backpack-tab__expand"
            disabled={(resources.crystals || 0) < expandCost}
            onClick={onExpand}
          >
            ➕ +10 мест · {expandCost} 💎
          </button>
        </header>

        <div className="backpack-tab__grid" role="list" aria-label="Слоты снаряжения">
        {Array.from({ length: backpackSlots }, (_, i) => {
          const item = slots[i] || null;
          const display = item ? resolveBackpackItemDisplay(item, displayCtx) : null;
          const slotClass = [
            'backpack-slot',
            item ? 'backpack-slot--filled' : 'backpack-slot--empty',
            display?.isEquipment ? `backpack-slot--equip backpack-slot--rarity-${display.rarity || 'common'}` : '',
            item?.type === 'chest' ? 'backpack-slot--chest' : '',
            item?.type === 'material' ? 'backpack-slot--material' : '',
          ].filter(Boolean).join(' ');
          return (
            <button
              key={i}
              type="button"
              role="listitem"
              className={slotClass}
              style={display?.isEquipment ? { '--slot-rarity-color': display.rarityColor, '--slot-rarity-glow': display.rarityGlow } : undefined}
              onClick={() => item && setSelected(item)}
              aria-label={display ? `${display.name} ×${item.count}` : `Пустой слот ${i + 1}`}
            >
              {display ? (
                <>
                  {display.isEquipment && (
                    <span className="backpack-slot__slot-badge" aria-hidden>{display.slotIcon}</span>
                  )}
                  <span className={`backpack-slot__icon ${display.isEquipment ? 'backpack-slot__icon--equip' : ''}`}>
                    {display.isEquipment && display.image ? (
                      <EquipSprite src={display.image} variant="backpack" className="backpack-slot__equip-img" />
                    ) : display.image ? (
                      <img src={display.image} alt="" onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }} />
                    ) : null}
                    <span className="backpack-slot__emoji" style={{ display: display.image ? 'none' : 'flex' }}>
                      {display.emoji || display.icon || '📦'}
                    </span>
                  </span>
                  {item.count > 1 && <span className="backpack-slot__count">×{item.count}</span>}
                </>
              ) : (
                <span className="backpack-slot__empty-mark" aria-hidden />
              )}
            </button>
          );
        })}
        </div>
      </div>

      {selectedDisplay && (
        <div className="backpack-detail" onClick={() => setSelected(null)}>
          <div
            className={`backpack-detail__panel ${selectedDisplay.isEquipment ? `backpack-detail__panel--equip backpack-detail__panel--rarity-${selectedDisplay.rarity || 'common'}` : ''}`}
            style={selectedDisplay.isEquipment ? { '--slot-rarity-color': selectedDisplay.rarityColor, '--slot-rarity-glow': selectedDisplay.rarityGlow } : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" className="backpack-detail__close" onClick={() => setSelected(null)}>✕</button>
            <div className={`backpack-detail__icon ${selectedDisplay.isEquipment ? 'backpack-detail__icon--equip' : ''}`}>
              {selectedDisplay.isEquipment && selectedDisplay.image ? (
                <EquipSprite src={selectedDisplay.image} variant="backpack" className="backpack-detail__equip-img" />
              ) : selectedDisplay.image ? (
                <img src={selectedDisplay.image} alt="" onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }} />
              ) : (
                <span>{selectedDisplay.emoji || selectedDisplay.icon}</span>
              )}
              {selectedDisplay.isEquipment && (
                <span className="backpack-detail__slot-badge">{selectedDisplay.slotIcon}</span>
              )}
            </div>
            <h3 className="backpack-detail__name" style={selectedDisplay.isEquipment ? { color: selectedDisplay.rarityColor } : undefined}>
              {selectedDisplay.name}
            </h3>
            <p className="backpack-detail__sub">
              {selectedDisplay.isEquipment ? (
                <>
                  <span className="backpack-detail__rarity">{selectedDisplay.rarityLabel}</span>
                  {' · '}{selectedDisplay.subtitle}
                  {selectedDisplay.reqLevel ? ` · Ур.${selectedDisplay.reqLevel}+` : ''}
                  {' · ×'}{selected.count}
                </>
              ) : (
                <>{selectedDisplay.subtitle} · ×{selected.count}</>
              )}
            </p>
            {selectedDisplay.bonusText && (
              <p className="backpack-detail__bonus">{selectedDisplay.bonusText}</p>
            )}
            {selectedDisplay.specialText && (
              <p className="backpack-detail__special">✦ {selectedDisplay.specialText}</p>
            )}
            {selectedDisplay.isEquipment && (
              <p className="backpack-detail__hint">Надеть можно в Кузнице</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
//  СУНДУК — открытие сундуков, добытых в боях
// ============================================================
const CHEST_TAB_TYPES = [
  { id: 'wood', icon: '🪵', img: CHEST_ICON_PATHS.wood, desc: 'За победы на этажах и волны монстров' },
  { id: 'iron', icon: '⚙️', img: CHEST_ICON_PATHS.iron, desc: 'За первое прохождение каждого 5-го этажа' },
  { id: 'gold', icon: '👑', img: CHEST_ICON_PATHS.gold, desc: 'За победу над боссом (каждый 10-й этаж)' },
];

const CHEST_REWARD_META = [
  { key: 'gold', icon: '🪙', label: 'Золото' },
  { key: 'wood', icon: '🪵', label: 'Дерево' },
  { key: 'stone', icon: '🪨', label: 'Камень' },
  { key: 'crystals', icon: '💎', label: 'Алмазы' },
  { key: 'heroDust', icon: '🧪', label: 'Пыль героев' },
  { key: 'summonCards', icon: '🎴', label: 'Карты призыва' },
];

function ChestRewardModal({ result, onClose }) {
  const rewards = CHEST_REWARD_META.filter((m) => (result.rewards[m.key] || 0) > 0);
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet chest-reward-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="chest-reward-burst" aria-hidden>🎁</div>
        <h3 className="chest-reward-title">
          {result.chestName}{result.opened > 1 ? ` ×${result.opened}` : ''}
        </h3>
        <div className="chest-reward-list">
          {rewards.map((m, i) => (
            <div key={m.key} className="chest-reward-row" style={{ '--reveal-delay': `${i * 0.12}s` }}>
              <span className="chest-reward-row__icon">{m.icon}</span>
              <span className="chest-reward-row__label">{m.label}</span>
              <b className="chest-reward-row__val">+{fmt(result.rewards[m.key])}</b>
            </div>
          ))}
        </div>
        <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>
          Забрать
        </button>
      </div>
    </div>
  );
}

function ChestTab({ backpackItems, userId, onUserUpdate, onError }) {
  const [openResult, setOpenResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const counts = {};
  for (const t of CHEST_TAB_TYPES) counts[t.id] = backpackItems?.[`chest:${t.id}`] || 0;
  const totalChests = Object.values(counts).reduce((s, v) => s + v, 0);

  async function openChest(chestId, count) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await api('/api/chest/open', { userId, chestId, count });
      onUserUpdate(data.user);
      setOpenResult(data);
    } catch (e) { onError(e); }
    setBusy(false);
  }

  return (
    <div className="tab-content chest-tab">
      <TabTitleRow titleImg={TAB_ICONS.shop} title="Сундук" helpTitle="Сундуки — откуда берутся">
        <p>Сундуки выпадают за победы на этажах в разделе <b>Арена → Монстры</b>.</p>
        <p>Первое прохождение этажа гарантирует сундук; боссы дают золотые.</p>
        <p>Содержимое растёт вместе с твоим прогрессом — открывать поздно не страшно.</p>
      </TabTitleRow>

      {totalChests === 0 && (
        <div className="chest-empty">
          <span className="chest-empty__icon-wrap">
            <NavIcon src={CHEST_ICON_PATHS.wood} alt="" className="chest-empty__icon-img" />
          </span>
          <p className="chest-empty__title">Пока пусто</p>
          <p className="chest-empty__text">
            Сундуки выпадают за победы на этажах Арены.<br />
            Первое прохождение этажа — гарантированный сундук!
          </p>
        </div>
      )}

      <div className="chest-list">
        {CHEST_TAB_TYPES.map((t) => {
          const meta = CHEST_META[t.id] || {};
          const count = counts[t.id];
          return (
            <div key={t.id} className={`chest-card chest-card--${t.id} ${count === 0 ? 'chest-card--empty' : ''}`}>
              <span className="chest-card__icon">
                {t.img ? (
                  <NavIcon src={t.img} alt="" className="chest-card__icon-img" />
                ) : (
                  t.icon
                )}
              </span>
              <div className="chest-card__info">
                <p className="chest-card__name">{meta.name || t.id}</p>
                <p className="chest-card__desc">{t.desc}</p>
              </div>
              <div className="chest-card__actions">
                <span className="chest-card__count">×{count}</span>
                <button
                  type="button" className="btn-tiny chest-card__open"
                  disabled={count === 0 || busy}
                  onClick={() => openChest(t.id, 1)}
                >
                  Открыть
                </button>
                {count > 1 && (
                  <button
                    type="button" className="btn-tiny chest-card__open-all"
                    disabled={busy}
                    onClick={() => openChest(t.id, Math.min(count, 10))}
                  >
                    ×{Math.min(count, 10)}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {openResult && <ChestRewardModal result={openResult} onClose={() => setOpenResult(null)} />}
    </div>
  );
}

function BackpackModal({ backpack, onClose, onDestroy }) {
  const entries = Object.entries(backpack || {}).filter(([, count]) => count > 0);
  const slotsUsed = entries.length;

  return (
    <div className="help-modal-overlay" onClick={onClose}>
      <div className="help-modal" style={{maxWidth:380, maxHeight:'80vh', overflowY:'auto'}} onClick={e=>e.stopPropagation()}>
        <button className="help-modal-close" onClick={onClose}>✕</button>
        <h3 className="help-modal-title">🃏 Карты героев</h3>
        <p className="amulet-slots-count">Дубликаты для слияния: {slotsUsed}</p>

        {entries.length === 0 && <p className="empty-text">Нет карт — дубликаты героев появятся после призыва</p>}

        <div className="backpack-list">
          {entries.map(([tid, count]) => {
            const catalogHero = HEROES_CATALOG.find(c => c.templateId === tid);
            const local = HERO_LOCAL[tid] || {};
            const canDestroy = catalogHero && catalogHero.rarity !== 'gold' && catalogHero.rarity !== 'legendary';
            return (
              <div key={tid} className="backpack-row">
                <div className="backpack-row-img">
                  {local.portrait ? <img src={local.portrait} alt="" /> : <span>⚔️</span>}
                </div>
                <div className="backpack-row-info">
                  <p className="backpack-row-name">{catalogHero?.name || tid}</p>
                  <p className="backpack-row-count">×{count} карт</p>
                </div>
                {canDestroy ? (
                  <button className="btn-tiny" onClick={() => onDestroy(tid, 1)}>Разрушить (+15🧪)</button>
                ) : (
                  <span className="backpack-locked-tag">только слияние</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function CodexHeroSlotLocked({ hero }) {
  const frameClass = hero.rarity === 'gold' ? 'gold' : (hero.rarity === 'legendary' || hero.rarity === 'purple') ? 'red' : 'bronze';
  return (
    <div className={`codex-hero-slot codex-hero-slot--locked codex-hero-slot--${frameClass}`} aria-hidden>
      <div className="codex-hero-slot__frame-wrap">
        <div className="codex-hero-slot__tab codex-hero-slot__tab--top" aria-hidden />
        <div className="codex-hero-slot__portrait codex-hero-slot__portrait--silhouette">
          <span className="codex-hero-slot__unknown">???</span>
        </div>
        <div className="codex-hero-slot__tab codex-hero-slot__tab--bottom" aria-hidden />
      </div>
      <div className="codex-hero-slot__footer">
        <span className="codex-hero-slot__name">Не открыт</span>
      </div>
    </div>
  );
}

function CodexHeroSlot({ hero, onClick, selected, disabled }) {
  const local = HERO_LOCAL[hero.templateId] || {};
  const frameClass = heroCodexFrameClass(hero);

  return (
    <button
      type="button"
      className={[
        'codex-hero-slot',
        `codex-hero-slot--${frameClass}`,
        selected ? 'codex-hero-slot--selected' : '',
        disabled ? 'codex-hero-slot--disabled' : '',
      ].filter(Boolean).join(' ')}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
    >
      <div className="codex-hero-slot__frame-wrap">
        <div className="codex-hero-slot__tab codex-hero-slot__tab--top" aria-hidden />
        <div className="codex-hero-slot__portrait">
          <HeroPortrait
            src={heroCodexPortraitSrc(hero)}
            frame={frameClass}
            size="codex"
            alt={hero.name}
            element={local.element}
          />
        </div>
        <div className="codex-hero-slot__tab codex-hero-slot__tab--bottom" aria-hidden />
      </div>
      <div className="codex-hero-slot__footer">
        <span className="codex-hero-slot__lvl">{hero.level}</span>
        <span className="codex-hero-slot__name">{hero.name}</span>
        <StarRow stars={hero.stars} maxStars={hero.maxStars} />
      </div>
    </button>
  );
}

function HeroesTab({ heroes, onLevelUp, onSkillUp, onAllocateExpertise, onResetExpertise, heroDust, onStarUp, backpack, backpackItems, onFuse, onDestroy, resources, tutorialPickHero = false }) {
  const [active, setActive] = useState(null);
  const [showBackpack, setShowBackpack] = useState(false);
  const cardBackpack = backpack || legacyBackpackFromItems(backpackItems);
  const cardSlotsUsed = Object.values(cardBackpack || {}).filter((c) => c > 0).length;
  const ownedTemplateIds = useMemo(() => new Set(heroes.map((h) => h.templateId)), [heroes]);
  const lockedCatalogHeroes = useMemo(
    () => HEROES_CATALOG.filter((c) => !ownedTemplateIds.has(c.templateId)).slice(0, 24),
    [ownedTemplateIds],
  );
  const hero = heroes.find(h => h.uid === active);
  const local = hero ? (HERO_LOCAL[hero.templateId] || {}) : {};
  const portrait = local.portrait || (hero ? hero.image : null);
  const skills = local.skills || (hero ? hero.skills : []);
  const starRarity2 = { 5:'legendary', 4:'epic', 3:'rare', 2:'common' };
  const rarity = hero ? (local.rarity || starRarity2[hero.maxStars] || 'common') : 'common';

  useEffect(() => {
    if (tutorialPickHero && heroes.length && !active) {
      setActive(heroes[0].uid);
    }
  }, [tutorialPickHero, heroes, active]);

  if (hero) {
    return (
      <div className="tab-content tab-content--hero-detail">
        <div className="hero-detail">
          <button className="back-btn" onClick={() => setActive(null)}>‹ К кодексу</button>

          {/* ── Большой портрет + базовая инфо ── */}
          <div className={`hero-detail-banner hero-detail-${rarity}`}>
            <div className="hero-detail-portrait">
              <img
                src={portrait}
                alt={hero.name}
                onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
              />
            </div>
            <div className="hero-detail-meta">
              <div className="hero-detail-badges">
                {local.element && (
                  <span className="hero-badge hero-badge-element">{local.element} {local.elementLabel}</span>
                )}
                {local.role && (
                  <span className="hero-badge hero-badge-role">{local.role}</span>
                )}
              </div>
              <h3 className="hero-detail-name">{hero.name}</h3>
              <StarRow stars={hero.stars} maxStars={hero.maxStars} />
              <p className="hero-detail-lvl">Уровень {hero.level} / 50</p>
              <div className="hero-hp-bar-row">
                <span>HP</span>
                <div className="hp-bar-track">
                  <div className="hp-bar-fill" style={{ width: `${Math.max(0,(hero.hp ?? hero.maxHp)/hero.maxHp*100)}%` }} />
                </div>
                <span>{hero.hp ?? hero.maxHp}/{hero.maxHp}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-gold"
            data-tutorial="hero-levelup"
            onClick={() => onLevelUp(hero.uid)}
            disabled={hero.level >= 50}
          >
            {hero.level >= 50 ? 'Максимальный уровень' : `Повысить уровень (Ур. ${hero.level} → ${hero.level + 1})`}
          </button>

          {/* ── Звёзды за Пыль Героев (дубликаты больше не сливаются автоматически) ── */}
          <h4 className="section-title">⭐ Звёзды</h4>
          <StarUpSection hero={hero} heroDust={heroDust} onStarUp={onStarUp}
            backpackCount={(cardBackpack && cardBackpack[hero.templateId]) || 0} onFuse={onFuse} />

          {/* ── Характеристики с полосками ── */}
          <h4 className="section-title">Характеристики</h4>
          <div className="stats-bars">
            <StatBar label="СИЛ" value={hero.stats?.str ?? (baseStats?.str ?? 0)} max={STAT_MAX.str} color={STAT_COLOR.str} />
            <StatBar label="ИНТ" value={hero.stats?.int ?? (baseStats?.int ?? 0)} max={STAT_MAX.int} color={STAT_COLOR.int} />
            <StatBar label="ВЫН" value={hero.stats?.sta ?? (baseStats?.sta ?? 0)} max={STAT_MAX.sta} color={STAT_COLOR.sta} />
            <StatBar label="ЛВК" value={hero.stats?.agi ?? (baseStats?.agi ?? 0)} max={STAT_MAX.agi} color={STAT_COLOR.agi} />
            <StatBar label="ТЧН" value={hero.stats?.acc ?? (baseStats?.acc ?? 0)} max={STAT_MAX.acc} color={STAT_COLOR.acc} />
          </div>

          {/* ── Экспертиза: очки поверх уровня, распределяются вручную ── */}
          <h4 className="section-title">🎓 Экспертиза</h4>
          <ExpertiseSection hero={hero} onAllocate={onAllocateExpertise} onReset={onResetExpertise} />

          {/* ── Навыки ── */}
          <h4 className="section-title">Навыки</h4>
          <div className="skills-list">
            {skills.map(s => {
              const locked = hero.level < s.unlockLevel;
              return (
                <div key={s.slot} className={`skill-card ${locked ? 'skill-card-locked' : ''}`}>
                  <SkillIcon skill={s} locked={locked} size="lg" className="skill-card-icon-wrap" />
                  <div className="skill-card-info">
                    <p className="skill-name">{s.name}</p>
                    <p className="skill-sub">
                      {locked ? `🔒 Откроется на ${s.unlockLevel} уровне` : s.desc}
                    </p>
                  </div>
                  {!locked && (
                    <button className="btn btn-small" onClick={() => onSkillUp(hero.uid, s.slot)}>
                      Ур.{s.level ?? 0}+
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="heroes-codex-screen">
      <div className="heroes-codex-screen__book">
        <header className="heroes-codex-screen__header">
          <h1 className="heroes-codex-screen__title">Герои</h1>
          <div className="heroes-codex-screen__actions">
            <HelpButton title="Прокачка героя">
              <p><b>Уровень</b> — за золото, до 50.</p>
              <p><b>Звёзды</b> — слей карты из рюкзака.</p>
              <p><b>Экспертиза</b> — очки поверх уровня.</p>
            </HelpButton>
            <button
              type="button"
              className="heroes-codex-screen__backpack"
              onClick={() => setShowBackpack(true)}
            >
              🃏 {cardSlotsUsed} карт
            </button>
          </div>
        </header>
        {showBackpack && (
          <BackpackModal
            backpack={cardBackpack}
            onClose={() => setShowBackpack(false)}
            onDestroy={onDestroy}
          />
        )}
        <div className="heroes-codex-screen__grid">
          {heroes.length === 0 && lockedCatalogHeroes.length === 0 && (
            <p className="heroes-codex-screen__empty">Призовите героев у Алтаря в Замке</p>
          )}
          {heroes.map((h) => (
            <CodexHeroSlot key={h.uid} hero={h} onClick={() => setActive(h.uid)} />
          ))}
          {lockedCatalogHeroes.map((c) => (
            <CodexHeroSlotLocked key={`locked-${c.templateId}`} hero={c} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================
//  АРЕНА — BattleScene (3×3, спрайты без чёрного фона)
// ============================================================
function BattleAnimationView(props) {
  return (
    <BattleScene
      {...props}
      heroesCatalog={HEROES_CATALOG}
      heroAssets={HERO_LOCAL}
      fmt={fmt}
    />
  );
}

function AutoBattleResultView({ result, onDone }) {
  return (
    <div className="battle-result battle-result--immersive">
      <div className="waves-result-sheet">
        <h2 className="waves-result-title">⚡ Авто-бой</h2>
        <p className="waves-result-count">
          Этаж <b>{result.floor}</b> — побед: <b>{result.battlesWon}</b>
          {result.battlesWon >= result.maxBattles ? ' (лимит)' : ''}
        </p>

        <div className="waves-result-list">
          {result.battles.map((b) => (
            <div key={b.battleNum} className={`waves-result-row ${b.winner === 'A' ? 'waves-row-win' : 'waves-row-lose'}`}>
              <span>Бой {b.battleNum}</span>
              <span>{b.winner === 'A' ? '✅ Победа' : '❌ Поражение'}</span>
            </div>
          ))}
        </div>

        <div className="waves-result-reward">
          <p className="waves-result-reward-title">Суммарная награда:</p>
          <BattleRewardList rewards={result.reward} fmt={fmt} variant="win" />
          {(result.chestDrops || []).map((c) => (
            <p key={c.id} className="battle-chest-drop">
              🎁 {c.name}{c.count > 1 ? ` ×${c.count}` : ''} — открой во вкладке «Сундук»
            </p>
          ))}
        </div>

        <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 14 }} onClick={onDone}>Продолжить</button>
      </div>
    </div>
  );
}

function ArenaHeroPicker({ heroes, activeSquad, onSquadChange }) {
  const [pickerSlot, setPickerSlot] = useState(null);
  const selected = activeSquad.filter(Boolean);
  const squadHeroes = activeSquad.map((uid) => heroes.find((h) => h.uid === uid) || null);

  function closePicker() {
    setPickerSlot(null);
  }

  function assignHero(heroUid) {
    if (pickerSlot === null) return;
    const next = [...activeSquad];
    const prevIdx = next.indexOf(heroUid);
    if (prevIdx >= 0 && prevIdx !== pickerSlot) next[prevIdx] = null;
    next[pickerSlot] = heroUid;
    onSquadChange(next);
    closePicker();
  }

  function clearSlot() {
    if (pickerSlot === null) return;
    const next = [...activeSquad];
    next[pickerSlot] = null;
    onSquadChange(next);
    closePicker();
  }

  const currentUid = pickerSlot !== null ? activeSquad[pickerSlot] : null;
  const usedInOtherSlots = new Set(
    activeSquad.filter((uid, i) => uid && i !== pickerSlot),
  );

  return (
    <>
      <div className="arena-hero-picker">
        <div className="arena-hero-picker__head">
          <span className="arena-hero-picker__title">Выберите отряд</span>
          <span className="arena-hero-picker__count">{selected.length}/3</span>
        </div>
        <div className="arena-hero-picker__squad-frame">
          <div className="arena-hero-picker__slots">
            {[0, 1, 2].map((i) => {
              const h = squadHeroes[i];
              const local = h ? (HERO_LOCAL[h.templateId] || {}) : {};
              const frameClass = h ? heroCodexFrameClass(h) : null;
              return (
                <button
                  key={i}
                  type="button"
                  data-tutorial={i === 0 ? 'squad-slot' : undefined}
                  className={`arena-hero-picker__slot ${h ? `arena-hero-picker__slot--filled arena-hero-picker__slot--${frameClass || 'bronze'}` : ''}`}
                  onClick={() => setPickerSlot(i)}
                  aria-label={h ? `Сменить ${h.name}` : `Слот ${i + 1}, выбрать героя`}
                >
                  {h ? (
                    <>
                      <div className="arena-hero-picker__portrait">
                        <HeroPortrait
                          src={heroCodexPortraitSrc(h)}
                          frame={frameClass}
                          size="picker"
                          alt={h.name}
                          element={local.element}
                          level={h.level}
                        />
                      </div>
                    </>
                  ) : (
                    <span className="arena-hero-picker__slot-empty">+</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <p className="arena-hero-picker__hint">Нажми на слот, чтобы выбрать героя</p>
      </div>

      {pickerSlot !== null && (
        <div className="sheet-overlay" onClick={closePicker}>
          <div className="sheet arena-hero-picker-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-header">
              <h3>{squadHeroes[pickerSlot] ? 'Сменить героя' : 'Выбрать героя'}</h3>
            </div>
            {squadHeroes[pickerSlot] && (
              <button type="button" className="btn btn-ghost arena-hero-picker-sheet__clear" onClick={clearSlot}>
                Убрать из отряда
              </button>
            )}
            <div className="arena-hero-picker-sheet__grid">
              {heroes.length === 0 && (
                <p className="arena-hero-picker-sheet__empty">Призовите героев у Алтаря в Замке</p>
              )}
              {heroes.map((h) => (
                <CodexHeroSlot
                  key={h.uid}
                  hero={h}
                  selected={h.uid === currentUid}
                  disabled={usedInOtherSlots.has(h.uid)}
                  onClick={() => assignHero(h.uid)}
                />
              ))}
            </div>
            <button type="button" className="btn btn-ghost" onClick={closePicker}>Закрыть</button>
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================
//  АРЕНА — этажи монстров + выбор отряда
// ============================================================
const PVE_FLOOR_VISIBLE = 24;
const BOSS_FLOOR_IMAGES = {
  10: '/images/monsters/boss-floor-10.png',
  20: '/images/monsters/boss-floor-20.png',
  30: '/images/monsters/boss-floor-30.png',
};

function bossImageForFloor(floor) {
  const key = floor <= 30 ? floor : (((Math.floor(floor / 10) - 1) % 3) + 1) * 10;
  return BOSS_FLOOR_IMAGES[key] || BOSS_FLOOR_IMAGES[10];
}

function floorPreviewImage(floor) {
  if (floor % 10 === 0) return bossImageForFloor(floor);
  return '/images/ui/battle/tab-monsters.png';
}

function isLockedFloor(floor, maxUnlocked) {
  return floor > maxUnlocked;
}

function pveFightBlockReason({ selected, selectedFloor, maxUnlocked, preview, previewLoading, previewError }) {
  if (previewLoading) return 'Подготовка боя…';
  if (previewError) return previewError;
  if (!selected.length) return 'Соберите отряд из героев выше';
  if (selectedFloor > maxUnlocked) return 'Сначала пройдите предыдущий этаж';
  if (!preview?.battleId) return 'Сессия боя не создана — обновите страницу (перезапустите backend, если играете локально)';
  return null;
}

function MonstersFloorList({ pveTier, selectedFloor, onSelectFloor }) {
  const listRef = useRef(null);
  const [passedExpanded, setPassedExpanded] = useState(false);
  const passedFloor = pveTier || 0;
  const maxUnlocked = passedFloor + 1;
  const listStart = passedExpanded ? 1 : Math.max(1, maxUnlocked - 8);
  const listEnd = Math.max(listStart + PVE_FLOOR_VISIBLE - 1, maxUnlocked + 12);
  const floors = Array.from({ length: listEnd - listStart + 1 }, (_, i) => listStart + i);
  const hasPassedBlock = passedFloor > 0 && !passedExpanded && listStart > 1;

  useEffect(() => {
    const root = listRef.current;
    if (!root || !selectedFloor) return;
    const row = root.querySelector(`[data-floor="${selectedFloor}"]`);
    row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedFloor]);

  return (
    <div className="monsters-floor-panel">
      <div className="battle-floor-banner battle-floor-banner--monsters">
        <span className="battle-floor-banner__icon-wrap">
          <NavIcon src="/images/ui/battle/tab-floors.png" alt="" />
        </span>
        <div className="battle-floor-banner__body">
          <p className="battle-floor-banner__title">Пройдено: этаж {passedFloor}</p>
          <p className="battle-floor-banner__sub">
            Текущий: {maxUnlocked}{maxUnlocked % 10 === 0 ? ' 👹 Босс' : ''}
          </p>
        </div>
      </div>

      <div className="tower-floor-list monsters-floor-list" ref={listRef}>
        {hasPassedBlock && (
          <button
            type="button"
            className="monsters-floor-collapsed"
            onClick={() => setPassedExpanded(true)}
          >
            <span className="monsters-floor-collapsed__label">Этажи 1–{passedFloor} ✓</span>
            <span className="monsters-floor-collapsed__hint">Показать пройденные</span>
          </button>
        )}
        {passedExpanded && passedFloor > 0 && (
          <button
            type="button"
            className="monsters-floor-collapsed monsters-floor-collapsed--open"
            onClick={() => setPassedExpanded(false)}
          >
            <span className="monsters-floor-collapsed__label">Свернуть этажи 1–{passedFloor}</span>
          </button>
        )}
        {floors.map((floor) => {
          const isDone = floor <= passedFloor;
          const isCurrent = floor === maxUnlocked;
          const isLocked = floor > maxUnlocked;
          const isBoss = floor % 10 === 0;
          const preview = floorPreviewImage(floor);
          return (
            <button
              key={floor}
              type="button"
              data-floor={floor}
              className={[
                'tower-floor-row',
                'monsters-floor-row',
                isDone ? 'tower-floor-done' : '',
                isCurrent ? 'tower-floor-next' : '',
                isLocked ? 'tower-floor-locked' : '',
                isBoss ? 'tower-floor-boss' : '',
                selectedFloor === floor ? 'tower-floor-selected' : '',
              ].filter(Boolean).join(' ')}
              disabled={isLocked}
              onClick={() => onSelectFloor(floor)}
            >
              <span className="monsters-floor-row__left">
                <span className="monsters-floor-row__thumb">
                  <img src={preview} alt="" onError={(e) => { e.target.src = '/images/ui/battle/tab-monsters.png'; }} />
                  {isBoss && <span className="monsters-floor-row__boss-badge">Босс</span>}
                </span>
                <span className="tower-floor-num">
                  Этаж {floor}
                </span>
              </span>
              <span className="monsters-floor-row__status">
                {isDone && <span className="tower-floor-tag">✓ пройден</span>}
                {isCurrent && <span className="tower-floor-tag tower-floor-tag-next">▶ текущий</span>}
                {isLocked && <span className="tower-floor-tag">🔒</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function BattleTab({ heroes, userId, pveTier, towerFloor, season, onUserUpdate, onPve, onPvp, onAutoPve, onTowerFight, battleResult, battleMeta, battleOutcomeCtx, autoBattleResult, towerResult, opponentName, onResetResult, onResetAutoBattle, onResetTowerResult, arenaEnergy, arenaEnergyMax, msUntilNextArenaEnergy, activeSquad, onSquadChange }) {
  const selected = activeSquad.filter(Boolean);
  const [battleMode, setBattleMode] = useState('monsters');
  const [focusTarget, setFocusTarget] = useState(null);
  const [pvePreview, setPvePreview] = useState(null);
  const [pvpPreview, setPvpPreview] = useState(null);
  const passedFloor = pveTier || 0;
  const maxUnlocked = passedFloor + 1;
  const [selectedFloor, setSelectedFloor] = useState(null);
  const [pvePreviewLoading, setPvePreviewLoading] = useState(false);
  const [pvePreviewError, setPvePreviewError] = useState(null);

  useEffect(() => {
    if (battleMode !== 'monsters') {
      setSelectedFloor(null);
      setFocusTarget(null);
    }
  }, [battleMode]);

  useEffect(() => {
    if (!userId || battleResult || autoBattleResult || battleMode !== 'monsters' || !selectedFloor) {
      if (!selectedFloor) {
        setPvePreview(null);
        setPvePreviewError(null);
        setPvePreviewLoading(false);
      }
      return undefined;
    }
    let cancelled = false;
    setPvePreviewLoading(true);
    setPvePreviewError(null);
    api('/api/battle/pve-preview', { userId, floor: selectedFloor })
      .then((data) => {
        if (cancelled) return;
        setPvePreview(data);
        if (!data?.battleId) {
          setPvePreviewError('Сервер не выдал сессию боя — перезапустите backend');
        }
      })
      .catch((e) => {
        if (cancelled) return;
        setPvePreview(null);
        setPvePreviewError(e.message || 'Не удалось загрузить превью боя');
      })
      .finally(() => {
        if (!cancelled) setPvePreviewLoading(false);
      });
    return () => { cancelled = true; };
  }, [userId, battleResult, autoBattleResult, battleMode, selectedFloor]);

  useEffect(() => {
    if (!userId || battleResult || autoBattleResult || battleMode !== 'pvp') return;
    api(`/api/battle/pvp-preview/${userId}`)
      .then(setPvpPreview)
      .catch(() => setPvpPreview(null));
  }, [userId, battleResult, autoBattleResult, battleMode]);

  const enemyPreview = pvePreview?.enemies || [];
  const isBossFloor = selectedFloor && selectedFloor % 10 === 0;
  const fightBlockReason = battleMode === 'monsters' && selectedFloor != null
    ? pveFightBlockReason({
      selected,
      selectedFloor,
      maxUnlocked,
      preview: pvePreview,
      previewLoading: pvePreviewLoading,
      previewError: pvePreviewError,
    })
    : null;
  const fightDisabled = !!fightBlockReason && fightBlockReason !== 'Подготовка боя…';

  return (
    <div className="tab-content tab-content--arena">
      <TabTitleRow titleImg={TAB_ICONS.battle} title="Арена" helpTitle="Монстры, Башня и PvP">
        <p><b>Монстры</b> — сражайся на этажах подземелья. Чем выше этаж, тем сильнее враги.</p>
        <p><b>Башня</b> — бесконечная лестница: новые этажи дают алмазы, боссы на каждом 10-м.</p>
        <p><b>Арена PvP</b> — лимит 12 попыток, восстанавливается по 1 за 5 минут.</p>
      </TabTitleRow>

      {!battleResult && !autoBattleResult && !towerResult ? (
        <>
          <div className="battle-mode-tabs">
            <button
              type="button"
              className={`battle-mode-tab ${battleMode === 'monsters' ? 'battle-mode-tab--active' : ''}`}
              onClick={() => setBattleMode('monsters')}
            >
              <span className="battle-mode-tab__icon-wrap">
                <NavIcon src="/images/ui/battle/tab-monsters.png" alt="" />
              </span>
              <span className="battle-mode-tab__label">Монстры</span>
              <span className="battle-mode-tab__sub">Этаж {maxUnlocked}</span>
            </button>
            <button
              type="button"
              className={`battle-mode-tab ${battleMode === 'tower' ? 'battle-mode-tab--active' : ''}`}
              onClick={() => setBattleMode('tower')}
            >
              <span className="battle-mode-tab__icon-wrap">
                <NavIcon src={TAB_ICONS.tower} alt="" />
              </span>
              <span className="battle-mode-tab__label">Башня</span>
              <span className="battle-mode-tab__sub">Этаж {towerFloor || 0}</span>
            </button>
            <button
              type="button"
              className={`battle-mode-tab ${battleMode === 'pvp' ? 'battle-mode-tab--active' : ''}`}
              onClick={() => setBattleMode('pvp')}
            >
              <span className="battle-mode-tab__icon-wrap">
                <NavIcon src="/images/ui/hub/hub-arena.png" alt="" />
              </span>
              <span className="battle-mode-tab__label">Арена PvP</span>
              <span className="battle-mode-tab__sub">Игроки</span>
            </button>
          </div>

          {battleMode === 'tower' ? (
            <TowerTab
              embedded
              heroes={heroes}
              userId={userId}
              towerFloor={towerFloor || 0}
              onFight={onTowerFight}
              towerResult={null}
              onResetResult={onResetTowerResult}
            />
          ) : (
          <>
          <ArenaHeroPicker heroes={heroes} activeSquad={activeSquad} onSquadChange={onSquadChange} />

          {battleMode === 'monsters' && (
            <>
              <MonstersFloorList
                pveTier={pveTier}
                selectedFloor={selectedFloor}
                onSelectFloor={(floor) => {
                  setFocusTarget(null);
                  setSelectedFloor(floor);
                }}
              />

              {selectedFloor != null && (
                <div className="sheet-overlay monsters-floor-sheet-overlay" onClick={() => setSelectedFloor(null)}>
                  <div className="sheet monsters-floor-sheet" onClick={(e) => e.stopPropagation()}>
                    <div className="sheet-handle" />
                    <button type="button" className="monsters-floor-sheet__close" onClick={() => setSelectedFloor(null)} aria-label="Закрыть">✕</button>

                    <div
                      className="stage-card monsters-floor-detail monsters-floor-detail--sheet floor-sheet-card"
                      style={{
                        '--world-color': isBossFloor ? '#c0392b' : '#e8b94d',
                        '--world-glow': isBossFloor ? 'rgba(192, 57, 43, 0.35)' : 'rgba(232, 185, 77, 0.3)',
                      }}
                    >
                      <div className="stage-card-header">
                        <h3 className="stage-card-name">
                          Этаж {selectedFloor}{isBossFloor ? ' 👹 Супер-монстр' : ''}
                        </h3>
                        {isBossFloor && enemyPreview[0]?.image && (
                          <div className="monsters-floor-detail__boss-preview">
                            <img src={enemyPreview[0].image} alt={enemyPreview[0].name} />
                          </div>
                        )}
                        <p className="stage-card-sub">
                          {isLockedFloor(selectedFloor, maxUnlocked)
                            ? 'Сначала пройди предыдущий этаж'
                            : enemyPreview.length > 0
                              ? `Противник: ${enemyPreview.map((e) => e.name).join(', ')}`
                              : 'Выбери отряд и начни бой'}
                        </p>
                        {pvePreview?.floorReward && selectedFloor === maxUnlocked && (
                          <p className="monsters-floor-reward">
                            🎁 За первое прохождение: {pvePreview.floorReward.name}
                          </p>
                        )}
                      </div>

                      {selected.length > 0 && enemyPreview.length > 0 && (
                        <div className="focus-target-row">
                          <span className="focus-target-label">🎯 Фокус-цель:</span>
                          <div className="focus-target-chips">
                            <button type="button" className={`focus-chip ${focusTarget === null ? 'focus-chip-active' : ''}`} onClick={() => setFocusTarget(null)}>Без фокуса</button>
                            {enemyPreview.map((e) => (
                              <button
                                key={e.templateId}
                                type="button"
                                className={`focus-chip ${focusTarget === e.name ? 'focus-chip-active' : ''}`}
                                onClick={() => setFocusTarget(e.name)}
                              >
                                {e.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="summon-buttons monsters-floor-actions">
                        {fightBlockReason && (
                          <p className={`monsters-floor-actions__hint ${pvePreviewError ? 'monsters-floor-actions__hint--error' : ''}`}>
                            {fightBlockReason}
                          </p>
                        )}
                        <button
                          type="button"
                          className="btn btn-gold monsters-floor-actions__fight"
                          data-tutorial="pve-fight"
                          disabled={fightDisabled}
                          onClick={() => {
                            onPve(selected, focusTarget, selectedFloor, pvePreview?.battleId);
                            setSelectedFloor(null);
                          }}
                        >
                          {isBossFloor ? '👹 Бой с боссом' : '⚔️ Бой'} — этаж {selectedFloor}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost monsters-floor-actions__auto"
                          disabled={fightDisabled}
                          onClick={() => {
                            onAutoPve(selected, focusTarget, selectedFloor, pvePreview?.battleId);
                            setSelectedFloor(null);
                          }}
                        >
                          ⚡ Авто-бой до поражения
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {battleMode === 'pvp' && (
            <>
              <PvpSeasonPanel season={season} userId={userId} fmt={fmt} onUserUpdate={onUserUpdate} compact />
              {pvpPreview && (
                <div className="pvp-opponent-card">
                  <div className="pvp-opponent-card__head">
                    <span className="pvp-opponent-card__badge">Соперник</span>
                    <h3 className="pvp-opponent-card__name">{pvpPreview.opponentName}</h3>
                    <PvpMatchBadge matchQuality={pvpPreview.matchQuality} />
                  </div>
                  <div className="pvp-opponent-card__ratings">
                    <div className="pvp-opponent-card__rating-block">
                      <span>Твой рейтинг</span>
                      <b>{pvpPreview.userRating ?? season?.arenaRating ?? '—'}</b>
                    </div>
                    <div className="pvp-opponent-card__rating-block">
                      <span>Соперник</span>
                      <b>{pvpPreview.opponentRating ?? '—'}</b>
                    </div>
                  </div>
                  <div className="pvp-opponent-card__power">
                    <span>⚡</span>
                    <b>{fmt(pvpPreview.power || 0)}</b>
                    <small>мощь</small>
                  </div>
                  <div className="pvp-opponent-card__roster">
                    {(pvpPreview.heroes || []).map((h, i) => (
                      <div key={i} className="pvp-opponent-card__hero">
                        {h.templateId ? (
                          <HeroPortrait
                            src={heroPortraitSrc(h.templateId)}
                            frame={heroPortraitFrameClass({ templateId: h.templateId, maxStars: h.maxStars || 5 })}
                            size="sm"
                            alt=""
                          />
                        ) : (
                          <span className="pvp-opponent-card__hero-ph">⚔️</span>
                        )}
                        <span className="pvp-opponent-card__hero-name">{h.name}</span>
                        <span className="pvp-opponent-card__hero-lvl">Ур.{h.level || '?'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {arenaEnergy !== undefined && (
                <div className="arena-energy-row">
                  <span className="arena-energy-label">⚡ Энергия арены: {arenaEnergy}/{arenaEnergyMax}</span>
                  {arenaEnergy < arenaEnergyMax && msUntilNextArenaEnergy > 0 && (
                    <span className="arena-energy-timer">+1 через {Math.ceil(msUntilNextArenaEnergy/60000)} мин</span>
                  )}
                </div>
              )}
              <div className="summon-buttons">
                <button className="btn btn-red" disabled={selected.length===0 || arenaEnergy===0 || !pvpPreview?.pvpSessionId} onClick={() => onPvp(selected, pvpPreview?.pvpSessionId)}>
                  🏆 PvP: Арена {arenaEnergy===0 ? '(нет энергии)' : ''}
                </button>
              </div>
            </>
          )}
          </>
          )}
        </>
      ) : towerResult ? (
        <BattleAnimationView
          battleResult={towerResult.result}
          battleMeta={towerResult.battleMeta}
          onDone={onResetTowerResult}
          outcomeContext={towerOutcomeCtx(towerResult)}
        />
      ) : autoBattleResult ? (
        <AutoBattleResultView result={autoBattleResult} onDone={onResetAutoBattle} />
      ) : (
        <BattleAnimationView
          battleResult={battleResult}
          battleMeta={battleMeta}
          opponentName={opponentName}
          onDone={onResetResult}
          outcomeContext={battleOutcomeCtx}
        />
      )}
    </div>
  );
}

// ============================================================
//  БАШНЯ — бесконечные этажи PvE
// ============================================================
const TOWER_VISIBLE_RANGE = 15; // сколько этажей показываем за раз в ленте

function TowerTab({ heroes, userId, towerFloor, onFight, towerResult, onResetResult, embedded = false }) {
  const [selectedFloor, setSelectedFloor] = useState(null);
  const [selectedHeroes, setSelectedHeroes] = useState([]);
  const [focusTarget, setFocusTarget] = useState(null);
  const [floorPreview, setFloorPreview] = useState(null);
  const [floorPreviewLoading, setFloorPreviewLoading] = useState(false);
  const [floorPreviewError, setFloorPreviewError] = useState(null);

  useEffect(() => {
    if (!userId || !selectedFloor || towerResult) {
      setFloorPreview(null);
      setFloorPreviewError(null);
      setFloorPreviewLoading(false);
      return undefined;
    }
    let cancelled = false;
    setFloorPreviewLoading(true);
    setFloorPreviewError(null);
    api('/api/battle/pve-preview', { userId, floor: selectedFloor })
      .then((data) => {
        if (cancelled) return;
        setFloorPreview(data);
        if (!data?.battleId) {
          setFloorPreviewError('Сервер не выдал сессию боя — перезапустите backend');
        }
      })
      .catch((e) => {
        if (cancelled) return;
        setFloorPreview(null);
        setFloorPreviewError(e.message || 'Не удалось загрузить превью боя');
      })
      .finally(() => {
        if (!cancelled) setFloorPreviewLoading(false);
      });
    return () => { cancelled = true; };
  }, [userId, selectedFloor, towerResult]);

  const enemyPreview = floorPreview?.enemies || [];

  const maxUnlocked = towerFloor + 1; // следующий доступный этаж
  const floors = Array.from({ length: Math.max(TOWER_VISIBLE_RANGE, maxUnlocked + 5) }, (_, i) => i + 1)
    .slice(Math.max(0, maxUnlocked - 5), Math.max(0, maxUnlocked - 5) + TOWER_VISIBLE_RANGE);

  function toggleHero(uid) {
    setSelectedHeroes(prev => {
      if (prev.includes(uid)) return prev.filter(u => u !== uid);
      if (prev.length >= 3) return prev;
      return [...prev, uid];
    });
  }

  function openFloor(floor) {
    if (floor > maxUnlocked) return;
    setSelectedFloor(floor);
    setSelectedHeroes([]);
    setFocusTarget(null);
  }

  const isBossFloor = selectedFloor && selectedFloor % 10 === 0;
  const towerFightBlockReason = selectedFloor
    ? pveFightBlockReason({
      selected: selectedHeroes,
      selectedFloor,
      maxUnlocked,
      preview: floorPreview,
      previewLoading: floorPreviewLoading,
      previewError: floorPreviewError,
    })
    : null;
  const towerFightDisabled = !!towerFightBlockReason && towerFightBlockReason !== 'Подготовка боя…';

  const body = (
    <>
      {!embedded && (
        <TabTitleRow titleImg={TAB_ICONS.tower} title="Этажи" helpTitle="Этажи — как это работает">
          <p>Бесконечная лестница монстров — чем выше этаж, тем сильнее враги.</p>
          <p>Новый этаж даёт алмазы (боссы на каждом 10-м — больше). Старые этажи можно перепроходить на ресурсы.</p>
        </TabTitleRow>
      )}

      <div className="battle-floor-banner battle-floor-banner--tower">
        <span className="battle-floor-banner__icon-wrap">
          <NavIcon src="/images/ui/battle/tab-floors.png" alt="" />
        </span>
        <div className="battle-floor-banner__body">
          <p className="battle-floor-banner__title">Рекорд: этаж {towerFloor}</p>
          <p className="battle-floor-banner__sub">Следующий: {maxUnlocked} {maxUnlocked % 10 === 0 ? '(👹 Босс!)' : ''}</p>
        </div>
      </div>

      {!towerResult || embedded ? (
        <>
          <div className="tower-floor-list">
            {floors.map(floor => {
              const isDone   = floor <= towerFloor;
              const isNext   = floor === maxUnlocked;
              const isLocked = floor > maxUnlocked;
              const isBoss   = floor % 10 === 0;
              return (
                <button
                  key={floor}
                  className={[
                    'tower-floor-row',
                    isDone ? 'tower-floor-done' : '',
                    isNext ? 'tower-floor-next' : '',
                    isLocked ? 'tower-floor-locked' : '',
                    isBoss ? 'tower-floor-boss' : '',
                    selectedFloor===floor ? 'tower-floor-selected' : '',
                  ].filter(Boolean).join(' ')}
                  disabled={isLocked}
                  onClick={() => openFloor(floor)}
                >
                  <span className="tower-floor-num">
                    <span className="tower-floor-num__icon">
                      <NavIcon className="nav-btn__icon-img--tiny" src={isBoss ? '/images/ui/battle/tab-monsters.png' : '/images/ui/battle/tab-floors.png'} alt="" />
                    </span>
                    Этаж {floor}
                  </span>
                  {isDone && <span className="tower-floor-tag">✓ пройден</span>}
                  {isNext && <span className="tower-floor-tag tower-floor-tag-next">+💎 новый</span>}
                  {isLocked && <span className="tower-floor-tag">🔒</span>}
                </button>
              );
            })}
          </div>

          {selectedFloor && (
            <div className="stage-card" style={{ '--world-color': isBossFloor?'#c0392b':'#e8b94d', '--world-glow': 'rgba(232,185,77,0.3)' }}>
              <div className="stage-card-header">
                <h3 className="stage-card-name">Этаж {selectedFloor} {isBossFloor ? '👹 Босс' : ''}</h3>
                <p className="stage-card-sub">Выбери до 3 героев</p>
              </div>
              <div className="heroes-grid heroes-grid--compact heroes-grid--picker" style={{maxHeight:'40vh',overflowY:'auto',marginBottom:10}}>
                {heroes.map(h => (
                  <HeroCard key={h.uid} hero={h} compact picker selected={selectedHeroes.includes(h.uid)} onClick={() => toggleHero(h.uid)} />
                ))}
              </div>
              {selectedHeroes.length > 0 && enemyPreview.length > 0 && (
                <div className="focus-target-row">
                  <span className="focus-target-label">🎯 Фокус-цель:</span>
                  <div className="focus-target-chips">
                    <button className={`focus-chip ${focusTarget===null?'focus-chip-active':''}`} onClick={()=>setFocusTarget(null)}>Без фокуса</button>
                    {enemyPreview.map((e) => (
                      <button key={e.templateId} className={`focus-chip ${focusTarget===e.name?'focus-chip-active':''}`}
                        onClick={()=>setFocusTarget(e.name)}>{e.name}</button>
                    ))}
                  </div>
                </div>
              )}
              {enemyPreview.length > 0 && (
                <p className="altar-desc" style={{ marginBottom: 8 }}>
                  Противник: {enemyPreview.map(e => e.name).join(', ')}
                </p>
              )}
              {towerFightBlockReason && (
                <p className={`monsters-floor-actions__hint ${floorPreviewError ? 'monsters-floor-actions__hint--error' : ''}`}>
                  {towerFightBlockReason}
                </p>
              )}
              <button className="stage-fight-btn" disabled={towerFightDisabled}
                onClick={() => onFight(selectedFloor, selectedHeroes, focusTarget, floorPreview?.battleId)}>
                {isBossFloor ? '👹 Бой с боссом' : '⚔️ Сразиться'}
              </button>
            </div>
          )}
        </>
      ) : (
        <BattleAnimationView
          battleResult={towerResult.result}
          battleMeta={towerResult.battleMeta}
          onDone={() => { onResetResult(); setSelectedFloor(null); }}
          outcomeContext={towerOutcomeCtx(towerResult)}
        />
      )}
    </>
  );

  return embedded ? body : <div className="tab-content">{body}</div>;
}

// ============================================================
//  ТЕРРИТОРИЯ — захват участков и добыча ресурсов (без алмазов)
// ============================================================
const TERRITORY_TYPES_UI = [
  { id:'gold',  name:'Золотые Прииски', icon:'⛏️', resIcon:'🪙', color:'#e8b94d', rate:90 },
  { id:'wood',  name:'Лесопилки',       icon:'🪵', resIcon:'🪵', color:'#4a8c4a', rate:70 },
  { id:'stone', name:'Каменоломни',     icon:'🪨', resIcon:'🪨', color:'#9aa3ad', rate:55 },
];
const TERRITORY_MAX_SLOTS_UI = 6;

const TERRITORY_GUARDS = [
  'Полевой Страж','Горный Страж','Рудничный Голем','Теневой Хранитель','Лесной Дух','Каменный Титан',
];

function TerritoryTimer({ claimedAt, rate }) {
  const [collected, setCollected] = useState(0);
  useEffect(() => {
    const update = () => {
      const elapsed = (Date.now() - claimedAt) / 3600000;
      setCollected(Math.floor(elapsed * rate));
    };
    update();
    const t = setInterval(update, 10000);
    return () => clearInterval(t);
  }, [claimedAt, rate]);
  return <span className="mine-acc">{fmt(Math.min(collected, rate * 8))} накоплено</span>;
}

function TerritoryTab({ territory, territorySlots, onAttack, onCollect, onRelease, onExpand, resources }) {
  return (
    <div className="tab-content">
      <TabTitleRow titleImg={TAB_ICONS.mines} title="Территория" helpTitle="Территория — как это работает">
        <p>Захвати участок победой над Стражем — он начинает приносить ресурс каждый час (до 8 часов накопления).</p>
        <p>Алмазы тут не фармятся — только золото, дерево, камень. Расширяй территорию за золото, до 6 участков на тип.</p>
      </TabTitleRow>
      <p className="altar-desc">Захвати участки — они приносят ресурсы каждый час. Алмазы здесь не фармятся.</p>

      {TERRITORY_TYPES_UI.map(type => {
        const slotCount = territorySlots?.[type.id] || 2;
        const slots = Array.from({ length: slotCount }, (_, i) => {
          const key   = `${type.id}_${i}`;
          const state = territory?.[key] || { claimed: false };
          const guardName = TERRITORY_GUARDS[i % TERRITORY_GUARDS.length];
          return { key, state, guardName, i };
        });
        const claimedCount = slots.filter(s => s.state.claimed).length;
        const canExpand = slotCount < TERRITORY_MAX_SLOTS_UI;
        const expandCost = Math.round(3500 * Math.pow(1.85, slotCount - 2));

        return (
          <div key={type.id} className="mine-section">
            <div className="mine-section-header">
              <span style={{ fontSize:20 }}>{type.resIcon}</span>
              <h3 className="mine-section-title" style={{ color: type.color }}>{type.name}</h3>
              <span className="mine-section-count">{claimedCount}/{slotCount} захвачено</span>
            </div>

            <div className="mine-slots">
              {slots.map(({ key, state, guardName, i }) => (
                <div key={key} className={`mine-slot ${state.claimed ? 'mine-slot-owned' : 'mine-slot-free'}`}
                  style={{ '--mine-color': type.color }}>
                  <div className="mine-slot-top">
                    <span className="mine-slot-icon">{state.claimed ? type.resIcon : '⚔️'}</span>
                    <div className="mine-slot-info">
                      <p className="mine-slot-name">{type.name.split(' ')[0]} #{i+1}</p>
                      {state.claimed ? (
                        <>
                          <p className="mine-slot-rate">+{type.rate}/ч</p>
                          <TerritoryTimer claimedAt={state.claimedAt} rate={type.rate} />
                        </>
                      ) : (
                        <p className="mine-slot-guard">Страж: {guardName}</p>
                      )}
                    </div>
                  </div>
                  <div className="mine-slot-actions">
                    {state.claimed ? (
                      <>
                        <button className="btn-tiny mine-collect-btn"
                          onClick={() => onCollect(key)}>Собрать</button>
                        <button className="btn-tiny mine-release-btn"
                          onClick={() => onRelease(key)}>Оставить</button>
                      </>
                    ) : (
                      <button className="btn-tiny mine-attack-btn"
                        onClick={() => onAttack(key, type.id, i)}>
                        ⚔️ Атаковать
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {canExpand && (
              <button className="territory-expand-btn" disabled={(resources.gold||0) < expandCost}
                onClick={() => onExpand(type.id)}>
                ➕ Новый участок — 🪙 {fmt(expandCost)}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ============================================================
//  МАГАЗИН + КОЛЕСО ФОРТУНЫ
// ============================================================
const SHOP_PACKAGES = [
  { id:'crystals_s', icon:'💎', name:'Мешок алмазов',       desc:'100 алмазов',              price:{ gold:500  }, give:{ crystals:100 }, isCrystalPurchase:true },
  { id:'crystals_m', icon:'💎', name:'Сундук алмазов',      desc:'300 алмазов',              price:{ gold:1200 }, give:{ crystals:300 }, isCrystalPurchase:true },
  { id:'crystals_l', icon:'💎', name:'Клад алмазов',        desc:'700 алмазов + 100 🪙',     price:{ gold:2500 }, give:{ crystals:700, gold:100 }, isCrystalPurchase:true },
  { id:'wood_pack',  icon:'🪵', name:'Вязанка дерева',      desc:'500 древесины',            price:{ gold:300  }, give:{ wood:500 } },
  { id:'stone_pack', icon:'🪨', name:'Партия камня',        desc:'400 камня',                price:{ gold:300  }, give:{ stone:400 } },
  { id:'resource_box',icon:'📦',name:'Ресурсный набор',     desc:'300 🪙 + 200 🪵 + 150 🪨', price:{ crystals:20 }, give:{ gold:300, wood:200, stone:150 } },
  { id:'hero_shards', icon:'🃏', name:'Карта призыва',      desc:'+1 призыв в Алтаре',       price:{ gold:800  }, give:{ summonCards:1 } },
  { id:'xp_boost',  icon:'⚡', name:'Свиток опыта',        desc:'+50 опыта Лорда',          price:{ gold:400  }, give:{ xp:50 } },
];

function WheelOfFortune({ userId, onUserUpdate }) {
  const [status, setStatus]   = useState(null); // { segments, freeReady, msLeft, spinCostCrystals }
  const [spinning, setSpinning] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [result, setResult]   = useState(null); // { segmentId, reward, wasFree }
  const [error, setError]     = useState('');

  const loadStatus = useCallback(async () => {
    try {
      const data = await api(`/api/wheel/status/${userId}`);
      setStatus(data);
    } catch (e) { setError(normalizeAppError(e)); }
  }, [userId]);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  async function handleSpin() {
    if (spinning || !status) return;
    setError('');
    setResult(null);
    setSpinning(true);

    // Крутим "барабан" по кругу — визуальная анимация замедления
    const segCount = status.segments.length;
    let ticks = 0;
    const totalTicks = 24;
    const spinTimer = setInterval(() => {
      ticks++;
      setHighlight(h => (h + 1) % segCount);
      if (ticks >= totalTicks) clearInterval(spinTimer);
    }, 90 + ticks * 4);

    try {
      const data = await api('/api/wheel/spin', { userId });
      // ждём пока анимация докрутится, потом показываем реальный результат
      setTimeout(() => {
        clearInterval(spinTimer);
        const idx = status.segments.findIndex(s => s.id === data.segmentId);
        setHighlight(idx >= 0 ? idx : 0);
        setResult(data);
        setSpinning(false);
        onUserUpdate(data.user);
        loadStatus();
      }, 2300);
    } catch (e) {
      clearInterval(spinTimer);
      setSpinning(false);
      setError(normalizeAppError(e));
    }
  }

  if (!status) return null;

  return (
    <div className="wheel-wrap">
      <h3 className="section-title">🎰 Колесо Фортуны</h3>
      <div className="wheel-reel">
        {status.segments.map((seg, i) => (
          <div key={seg.id} className={`wheel-seg ${i === highlight ? 'wheel-seg-active' : ''}`}>
            {seg.label}
          </div>
        ))}
      </div>

      {error && <p className="sheet-error">{error}</p>}

      {result && !spinning && (
        <div className="wheel-result">
          🎉 Выпало: <b>{status.segments.find(s=>s.id===result.segmentId)?.label}</b>
          {result.wasFree && <span className="wheel-free-tag"> (бесплатный спин)</span>}
        </div>
      )}

      <button className="btn btn-red" disabled={spinning} onClick={handleSpin}>
        {spinning ? 'Крутим…' : status.freeReady
          ? '🎁 Бесплатный спин'
          : `💎 Спин за ${status.spinCostCrystals}`}
      </button>
      {!status.freeReady && (
        <p className="wheel-cooldown">Бесплатный спин через {Math.ceil(status.msLeft / 3600000)} ч</p>
      )}
    </div>
  );
}

function ShopTab({ userId, resources, onBuy, localBonus, onUserUpdate, vip }) {
  const [bought, setBought]   = useState({});
  const [msg, setMsg]         = useState('');

  const vipDiscount = vip?.shopDiscount || 0;

  const displayRes = {
    gold:     (resources.gold     || 0) + (localBonus.gold     || 0),
    crystals: (resources.crystals || 0) + (localBonus.crystals || 0),
  };

  function priceWithDiscount(pkg) {
    if (!pkg.isCrystalPurchase || !pkg.price.gold) return pkg.price;
    return { ...pkg.price, gold: Math.round(pkg.price.gold * (1 - vipDiscount)) };
  }

  function canAfford(price) {
    return Object.entries(price).every(([k,v]) => (displayRes[k] || 0) >= v);
  }

  async function handleBuy(pkg) {
    const price = priceWithDiscount(pkg);
    if (!canAfford(price)) { setMsg('Недостаточно ресурсов!'); setTimeout(()=>setMsg(''),2000); return; }

    if (pkg.isCrystalPurchase) {
      // Покупка алмазов идёт через сервер честно — она копит VIP-прогресс
      try {
        const data = await api('/api/shop/buy-crystals', { userId, packId: pkg.id });
        onUserUpdate(data.user);
        setBought(b => ({ ...b, [pkg.id]: (b[pkg.id]||0)+1 }));
        setMsg(`✅ Куплено: ${pkg.name}`);
      } catch (e) { setMsg(e.message); }
    } else if (pkg.give.summonCards) {
      try {
        const data = await api('/api/shop/buy-pack', { userId, packId: pkg.id });
        onUserUpdate(data.user);
        setBought(b => ({ ...b, [pkg.id]: (b[pkg.id]||0)+1 }));
        setMsg(`✅ Куплено: ${pkg.name}`);
      } catch (e) { setMsg(e.message); }
    } else {
      onBuy(pkg);
      setBought(b => ({ ...b, [pkg.id]: (b[pkg.id]||0)+1 }));
      setMsg(`✅ Куплено: ${pkg.name}`);
    }
    setTimeout(()=>setMsg(''),2000);
  }

  return (
    <div className="tab-content">
      <TabTitleRow titleImg={TAB_ICONS.shop} title="Магазин" helpTitle="Магазин — как это работает">
        <p>Покупка алмазов увеличивает VIP-прогресс — постоянный бонус к доходу и урону, не разовый.</p>
        <p>Колесо Фортуны — 1 бесплатный спин раз в 20 часов, платный за алмазы без лимита.</p>
      </TabTitleRow>
      <div className="shop-balance">
        <span>🪙 {fmt(displayRes.gold)}</span>
        <span>💎 {fmt(displayRes.crystals)}</span>
      </div>
      {msg && <p className="forge-msg">{msg}</p>}
      {vipDiscount > 0 && (
        <div className="forge-discount-banner" style={{marginBottom:10}}>
          👑 VIP {vip.level}: скидка на алмазы −{Math.round(vipDiscount*100)}%
        </div>
      )}

      <WheelOfFortune userId={userId} onUserUpdate={onUserUpdate} />

      <h3 className="section-title" style={{marginTop:18}}>🛒 Наборы</h3>
      <div className="shop-grid">
        {SHOP_PACKAGES.map(pkg => {
          const price = priceWithDiscount(pkg);
          const affordable = canAfford(price);
          const priceKey   = Object.keys(price)[0];
          const priceVal   = Object.values(price)[0];
          const priceIcon  = { gold:'🪙', crystals:'💎' }[priceKey];
          return (
            <div key={pkg.id} className={`shop-card ${!affordable ? 'shop-card-locked' : ''}`}>
              <span className="shop-card-icon">{pkg.icon}</span>
              <p className="shop-card-name">{pkg.name}</p>
              <p className="shop-card-desc">{pkg.desc}</p>
              <button
                className={`shop-buy-btn ${affordable ? 'shop-buy-active' : ''}`}
                onClick={() => handleBuy(pkg)}
                disabled={!affordable}
              >
                {priceIcon} {fmt(priceVal)}
                {pkg.isCrystalPurchase && vipDiscount > 0 && (
                  <s className="cu-cost-orig"> {fmt(pkg.price.gold)}</s>
                )}
              </button>
              {bought[pkg.id] > 0 && <span className="shop-bought-badge">{bought[pkg.id]}×</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
//  РЕЙТИНГ
// ============================================================
function GlobalLeaderboard({ userId, mode = 'power' }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setList(null);
    setError('');
    const path = mode === 'arena' ? '/api/pvp/leaderboard' : '/api/leaderboard';
    api(path).then((d) => setList(d.leaderboard)).catch((e) => setError(normalizeAppError(e)));
  }, [mode]);

  if (error) return <p className="sheet-error">{error}</p>;
  if (!list) return <p className="empty-text">Загрузка…</p>;

  return (
    <div className="leaderboard-list">
      {list.length === 0 && <p className="empty-text">Пока нет игроков в рейтинге</p>}
      {list.map((p) => (
        <div key={p.id} className={`leaderboard-row ${p.id === userId ? 'leaderboard-row-me' : ''}`}>
          <span className={`leaderboard-rank ${p.rank <= 3 ? 'leaderboard-rank-top' : ''}`}>
            {p.rank === 1 ? '🥇' : p.rank === 2 ? '🥈' : p.rank === 3 ? '🥉' : `#${p.rank}`}
          </span>
          <span className="leaderboard-name">{p.firstName}{p.id === userId ? ' (ты)' : ''}</span>
          {mode === 'arena' ? (
            <>
              <span className="leaderboard-rating-val">🏅 {p.arenaRating}</span>
              <span className="leaderboard-wl">{p.wins}П / {p.losses}П</span>
            </>
          ) : (
            <>
              <span className="leaderboard-power">⚡ {fmt(p.power)}</span>
              <span className="leaderboard-wl">{p.wins}П / {p.losses}Пор</span>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

function RatingTab({ userId, lordNick, lord, wins, losses, power, heroes, pveTier, towerFloor, season, onUserUpdate }) {
  const [boardMode, setBoardMode] = useState('arena');
  const totalStages = (pveTier || 0) + (towerFloor || 0);
  const winRate     = wins + losses > 0 ? Math.round((wins / (wins + losses)) * 100) : 0;

  const stats = [
    { img: TAB_ICONS.battle, label:'Мощь армии',     value: fmt(power),          color:'#f6cd5f' },
    { glyph:'🏅',             label:'Рейтинг арены',  value: season?.arenaRating ?? '—', color:'#7b7bff' },
    { glyph:'W',              label:'Побед',          value: wins,                 color:'#6fcf97' },
    { glyph:'L',              label:'Поражений',      value: losses,               color:'#e05555' },
    { glyph:'%',              label:'Винрейт',        value: winRate + '%',        color:'#7b7bff' },
    { img: TAB_ICONS.mines,   label:'Этапов пройдено',value: totalStages,          color:'#5aa7e0' },
    { img: LORD_EMBLEM,       label:'Уровень Лорда',  value: lord.level,           color:'#e8b94d' },
    { img: TAB_ICONS.altar,   label:'Легендарных',    value: heroes.filter(h=>h.maxStars===5).length, color:'#c0392b' },
  ];

  return (
    <div className="tab-content">
      <TabTitleRow titleImg={TAB_ICONS.rating} title="Рейтинг" helpTitle="Рейтинг — что означают цифры">
        <p>Мощь считается из статов героев + бонус от надетого снаряжения.</p>
        <p>Проценты в «Бонусах замка» — реальные, они уже применяются в бою и экономике, не просто для вида.</p>
      </TabTitleRow>

      <div className="rating-hero-banner">
        <div className="rating-avatar"><NavIcon src={LORD_EMBLEM} alt="" className="rating-avatar__icon" /></div>
        <div>
          <h3 className="rating-nick">{lordNick || 'Лорд'}</h3>
          <p className="rating-sub">Лорд {lord.level} уровня · Age of Blood</p>
        </div>
      </div>

      <div className="rating-stats-grid">
        {stats.map(s => (
          <div key={s.label} className="rating-stat-card">
            {s.img
              ? <NavIcon src={s.img} alt="" className="rating-stat-icon-img" />
              : <span className="rating-stat-glyph">{s.glyph}</span>}
            <b className="rating-stat-val" style={{ color: s.color }}>{s.value}</b>
            <span className="rating-stat-label">{s.label}</span>
          </div>
        ))}
      </div>

      <PvpSeasonPanel season={season} userId={userId} fmt={fmt} onUserUpdate={onUserUpdate} />

      <h3 className="section-title">🥇 Рейтинг</h3>
      <div className="leaderboard-mode-tabs">
        <button
          type="button"
          className={`leaderboard-mode-tab ${boardMode === 'arena' ? 'leaderboard-mode-tab--active' : ''}`}
          onClick={() => setBoardMode('arena')}
        >
          🏅 Арена
        </button>
        <button
          type="button"
          className={`leaderboard-mode-tab ${boardMode === 'power' ? 'leaderboard-mode-tab--active' : ''}`}
          onClick={() => setBoardMode('power')}
        >
          ⚡ Мощь
        </button>
      </div>
      <GlobalLeaderboard userId={userId} mode={boardMode} />

      <div className="rating-progress-section" style={{marginTop:16}}>
        <h3 className="section-title">📈 Прогресс PvE</h3>
        <div className="rating-world-row">
          <span style={{fontSize:16}}>👹</span>
          <span className="rating-world-name">Подземелье</span>
          <span className="rating-world-pct">этаж {pveTier || 0}</span>
        </div>
        <div className="rating-world-row">
          <span style={{fontSize:16}}>🗼</span>
          <span className="rating-world-name">Башня</span>
          <span className="rating-world-pct">этаж {towerFloor || 0}</span>
        </div>
      </div>

      <div className="rating-top-heroes">
        <h3 className="section-title"><NavIcon src={TAB_ICONS.heroes} alt="" className="section-title__icon" /> Топ герои</h3>
        {heroes.length === 0
          ? <p className="empty-text">Призови героев в Алтаре</p>
          : (
            <div className="heroes-grid">
              {[...heroes].sort((a,b)=>b.level-a.level).slice(0,6).map(h=>(
                <HeroCard key={h.uid} hero={h} />
              ))}
            </div>
          )
        }
      </div>
    </div>
  );
}

// ============================================================
//  ГИЛЬДИЯ — браузер гильдий, создание, рейд-босс подземелья
// ============================================================
const GUILD_EMBLEMS = ['🛡️','⚔️','🐉','🦅','🔥','⚡','💀','👑','🌙','🗡️'];

function GuildBrowser({ userId, onGuildJoined }) {
  const [list, setList]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName]       = useState('');
  const [icon, setIcon]       = useState(GUILD_EMBLEMS[0]);
  const [error, setError]     = useState('');

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api('/api/guild/list');
      setList(data.guilds);
    } catch (e) { setError(normalizeAppError(e)); }
    setLoading(false);
  }, []);

  useEffect(() => { loadList(); }, [loadList]);

  async function handleJoin(guildId) {
    try {
      const data = await api('/api/guild/join', { userId, guildId });
      onGuildJoined(data.guild);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleCreate() {
    if (!name.trim()) { setError('Введи название гильдии'); return; }
    try {
      const data = await api('/api/guild/create', { userId, name, icon });
      onGuildJoined(data.guild);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  return (
    <div className="tab-content">
      <TabTitleRow titleImg={TAB_ICONS.guild} title="Гильдии" helpTitle="Гильдии — как это работает">
        <p>Гильд-босс — один общий пул HP на всю гильдию, а не у каждого свой.</p>
        <p>Победа даёт награду сразу всем участникам, независимо от того, кто нанёс больше урона.</p>
      </TabTitleRow>
      <p className="altar-desc">Объединяйся с другими Лордами и бей общего босса подземелья</p>

      {error && <p className="sheet-error">{error}</p>}

      {!creating ? (
        <button className="btn btn-gold" onClick={() => setCreating(true)}>➕ Создать свою гильдию</button>
      ) : (
        <div className="guild-create-box">
          <p className="cds-hint" style={{margin:'0 0 8px'}}>Эмблема гильдии</p>
          <div className="guild-emblem-picker">
            {GUILD_EMBLEMS.map(e => (
              <button key={e} className={`guild-emblem-btn ${icon===e?'guild-emblem-active':''}`}
                onClick={() => setIcon(e)}>{e}</button>
            ))}
          </div>
          <input className="intro-input" style={{marginTop:10}} placeholder="Название гильдии…" maxLength={24}
            value={name} onChange={e => setName(e.target.value)} />
          <div className="summon-buttons" style={{marginTop:10}}>
            <button className="btn btn-gold" onClick={handleCreate}>Создать</button>
            <button className="btn btn-ghost" onClick={() => setCreating(false)}>Отмена</button>
          </div>
        </div>
      )}

      <h4 className="section-title">Существующие гильдии</h4>
      {loading ? (
        <p className="empty-text">Загрузка…</p>
      ) : list?.length === 0 ? (
        <p className="empty-text">Пока нет ни одной гильдии — стань первым!</p>
      ) : (
        <div className="guild-list">
          {list?.map(g => (
            <div key={g.id} className="guild-list-row">
              <span className="guild-list-icon">{g.icon}</span>
              <div className="guild-list-info">
                <p className="guild-list-name">{g.name}</p>
                <p className="guild-list-sub">{g.memberCount}/{g.maxMembers} участников · Босс ур.{g.bossLevel}</p>
              </div>
              <button className="btn-tiny" disabled={g.memberCount >= g.maxMembers}
                onClick={() => handleJoin(g.id)}>
                {g.memberCount >= g.maxMembers ? 'Полная' : 'Вступить'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function GuildBossFight({ userId, heroes, guild, onAfterAttack }) {
  const [selected, setSelected]   = useState([]);
  const [fighting, setFighting]   = useState(false);
  const [lastResult, setLastResult] = useState(null); // { damageDealt, defeated, rewardAll, reward }
  const [error, setError]         = useState('');

  function toggle(uid) {
    setSelected(prev => prev.includes(uid) ? prev.filter(u=>u!==uid) : prev.length<3 ? [...prev,uid] : prev);
  }

  async function handleAttack() {
    if (!selected.length) return;
    setFighting(true);
    setError('');
    try {
      const data = await api('/api/guild/boss/attack', { userId, heroUids: selected });
      setLastResult({
        damageDealt: data.damageDealt,
        defeated: data.defeated,
        rewardAll: data.rewardAll,
        reward: data.reward,
      });
      onAfterAttack(data.guild);
    } catch (e) { setError(normalizeAppError(e)); }
    setFighting(false);
  }

  const boss = guild.boss;
  const hpPct = Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100));

  return (
    <div className="guild-boss-wrap">
      <div className="guild-boss-card">
        <div className="guild-boss-icon">{boss.icon}</div>
        <p className="guild-boss-name">{boss.name}</p>
        <p className="guild-boss-lvl">Подземелье, уровень {boss.level}</p>
        <div className="guild-boss-hp-track">
          <div className="guild-boss-hp-fill" style={{ width: `${hpPct}%` }} />
        </div>
        <p className="guild-boss-hp-text">{fmt(boss.hp)} / {fmt(boss.maxHp)} HP</p>
        {boss.defeatedCount > 0 && (
          <p className="guild-boss-defeated">🏆 Повержен {boss.defeatedCount} раз(а) гильдией</p>
        )}
      </div>

      {lastResult && (
        <div className={`guild-attack-result ${lastResult.defeated ? 'guild-attack-win' : ''}`}>
          <p>Ты нанёс боссу <b>{fmt(lastResult.damageDealt)}</b> урона!</p>
          <p className="guild-attack-reward">+{lastResult.reward.gold} 🪙 +{lastResult.reward.crystals} 💎</p>
          {lastResult.defeated && (
            <p className="guild-attack-defeat-msg">
              💥 БОСС ПОВЕРЖЕН! Вся гильдия получила +{lastResult.rewardAll.gold} 🪙 +{lastResult.rewardAll.crystals} 💎
            </p>
          )}
        </div>
      )}

      {error && <p className="sheet-error">{error}</p>}

      <p className="altar-desc" style={{marginTop:14}}>Выбери до 3 героев для атаки</p>
      <div className="heroes-grid">
        {heroes.map(h => (
          <HeroCard key={h.uid} hero={h} selected={selected.includes(h.uid)} onClick={() => toggle(h.uid)} />
        ))}
      </div>
      <button className="btn btn-red" style={{marginTop:10}} disabled={!selected.length || fighting} onClick={handleAttack}>
        {fighting ? 'Бой идёт…' : '⚔️ Атаковать босса'}
      </button>
    </div>
  );
}

function GuildScreen({ userId, guild, heroes, onGuildUpdate, onLeave }) {
  const [tab, setTab] = useState('boss'); // 'boss' | 'members'

  async function handleLeave() {
    if (!window.confirm('Точно покинуть гильдию?')) return;
    try {
      await api('/api/guild/leave', { userId });
      onLeave();
    } catch (e) {}
  }

  return (
    <div className="tab-content">
      <div className="guild-header">
        <span className="guild-header-icon">{guild.icon}</span>
        <div>
          <h2 className="guild-header-name">{guild.name}</h2>
          <p className="guild-header-sub">{guild.memberCount}/{guild.maxMembers} · ⚡ {fmt(guild.totalPower)}</p>
        </div>
      </div>

      <div className="castle-inner-tabs">
        <button className={`cit-btn ${tab==='boss'?'cit-active':''}`} onClick={()=>setTab('boss')}>👹 Подземелье</button>
        <button className={`cit-btn ${tab==='members'?'cit-active':''}`} onClick={()=>setTab('members')}>👥 Участники</button>
      </div>

      {tab === 'boss' && (
        <GuildBossFight userId={userId} heroes={heroes} guild={guild} onAfterAttack={onGuildUpdate} />
      )}

      {tab === 'members' && (
        <div className="guild-members-list">
          {guild.members.map((m, i) => (
            <div key={m.id} className="guild-member-row">
              <span className="guild-member-rank">#{i+1}</span>
              <span className="guild-member-name">{m.isOwner ? '👑 ' : ''}{m.firstName}</span>
              <span className="guild-member-power">⚡ {fmt(m.power)}</span>
            </div>
          ))}
          <h4 className="section-title">🏆 Урон по боссу (текущий цикл)</h4>
          {guild.leaderboard.filter(m => m.damageDealt > 0).length === 0 ? (
            <p className="empty-text">Ещё никто не атаковал босса</p>
          ) : (
            guild.leaderboard.filter(m => m.damageDealt > 0).map((m, i) => (
              <div key={m.id} className="guild-member-row">
                <span className="guild-member-rank">#{i+1}</span>
                <span className="guild-member-name">{m.firstName}</span>
                <span className="guild-member-power" style={{color:'#e05555'}}>{fmt(m.damageDealt)} урона</span>
              </div>
            ))
          )}
          <button className="btn btn-ghost" style={{marginTop:16}} onClick={handleLeave}>Покинуть гильдию</button>
        </div>
      )}
    </div>
  );
}

function GuildTab({ userId, heroes }) {
  const [guild, setGuild]     = useState(undefined); // undefined=loading, null=no guild, object=has guild
  const [error, setError]     = useState('');

  const loadGuild = useCallback(async () => {
    try {
      const data = await api(`/api/guild/mine/${userId}`);
      setGuild(data.guild);
    } catch (e) { setError(normalizeAppError(e)); setGuild(null); }
  }, [userId]);

  useEffect(() => { loadGuild(); }, [loadGuild]);

  if (guild === undefined) {
    return <div className="tab-content"><p className="empty-text">Загрузка…</p></div>;
  }
  if (!guild) {
    return <GuildBrowser userId={userId} onGuildJoined={setGuild} />;
  }
  return (
    <GuildScreen
      userId={userId}
      guild={guild}
      heroes={heroes}
      onGuildUpdate={setGuild}
      onLeave={() => setGuild(null)}
    />
  );
}


// ============================================================
//  СОБЫТИЯ — ежедневные квесты (с сервера)
// ============================================================
function formatDailyQuestReward(reward) {
  if (!reward) return '';
  return Object.entries(reward).map(([k, v]) => {
    const meta = RES_META[k];
    return `${fmt(v)} ${meta?.emoji || (k === 'crystals' ? '💎' : k)}`;
  }).join(' · ');
}

function EventsTab({ quests, onClaim, claimingId }) {
  return (
    <div className="tab-content">
      <TabTitleRow titleImg={TAB_ICONS.events} title="Ежедневные задания" helpTitle="Задания">
        <p>Список обновляется каждый день. Выполняй условия и забирай награду — золото и алмазы.</p>
      </TabTitleRow>
      <div className="quest-list">
        {quests.map((q, idx) => (
          <div
            key={q.id}
            className={`quest-card ${q.claimed ? 'quest-done' : ''} ${q.claimable ? 'quest-claimable' : ''}`}
          >
            <span className="quest-icon" aria-hidden>{q.icon}</span>
            <div className="quest-info">
              <p className="quest-title">{q.title}</p>
              <div className="quest-progress">
                <div className="quest-progress__track">
                  <div
                    className="quest-progress__fill"
                    style={{ width: `${Math.min(100, Math.round((q.progress / q.target) * 100))}%` }}
                  />
                </div>
                <span className="quest-progress__text">{q.progress}/{q.target}</span>
              </div>
              <p className="quest-reward">Награда: {formatDailyQuestReward(q.reward)}</p>
            </div>
            <button
              type="button"
              className={`btn-tiny ${q.claimable ? 'btn-gold' : ''}`}
              data-tutorial={idx === 0 ? 'quest-claim' : undefined}
              disabled={!q.claimable || q.claimed || claimingId === q.id}
              onClick={() => onClaim(q.id)}
            >
              {q.claimed ? 'Получено' : q.claimable ? 'Забрать' : 'В процессе'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

const TUTORIAL_STEPS = [
  { title: 'Призови героя', hint: 'Нажми «Призвать» на Алтаре — так ты получишь нового бойца.', target: 'summon' },
  { title: 'Собери отряд', hint: 'На арене выбери героя в первый слот отряда.', target: 'squad-slot' },
  { title: 'Сразись с монстрами', hint: 'Начни бой на текущем этаже подземелья.', target: 'pve-fight' },
  { title: 'Прокачай героя', hint: 'Повысь уровень любого героя во вкладке «Герои».', target: 'hero-levelup' },
  { title: 'Забери награду', hint: 'Выполни задание и нажми «Забрать».', target: 'quest-claim' },
];

function TutorialOverlay({ step, onNext, onSkip }) {
  const cfg = TUTORIAL_STEPS[step];
  const [spot, setSpot] = useState(null);

  useEffect(() => {
    if (!cfg) return undefined;
    function updateSpot() {
      const el = document.querySelector(`[data-tutorial="${cfg.target}"]`);
      if (!el) {
        setSpot(null);
        return;
      }
      const r = el.getBoundingClientRect();
      setSpot({
        top: r.top - 6,
        left: r.left - 6,
        width: r.width + 12,
        height: r.height + 12,
      });
    }
    updateSpot();
    const timer = setInterval(updateSpot, 350);
    window.addEventListener('resize', updateSpot);
    window.addEventListener('scroll', updateSpot, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', updateSpot);
      window.removeEventListener('scroll', updateSpot, true);
    };
  }, [step, cfg]);

  if (!cfg) return null;

  return (
    <div className="tutorial-overlay" role="dialog" aria-label="Обучение">
      {spot && (
        <div
          className="tutorial-spotlight"
          style={{
            top: spot.top,
            left: spot.left,
            width: spot.width,
            height: spot.height,
          }}
        />
      )}
      <div className="tutorial-card">
        <div className="tutorial-card__dots" aria-hidden>
          {TUTORIAL_STEPS.map((_, i) => (
            <span
              key={i}
              className={`tutorial-card__dot ${i === step ? 'tutorial-card__dot--active' : ''} ${i < step ? 'tutorial-card__dot--done' : ''}`}
            />
          ))}
        </div>
        <p className="tutorial-card__step">Шаг {step + 1} / {TUTORIAL_STEPS.length}</p>
        <h3 className="tutorial-card__title">{cfg.title}</h3>
        <p className="tutorial-card__hint">{cfg.hint}</p>
        <div className="tutorial-card__actions">
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onSkip}>Пропустить</button>
          <button type="button" className="btn btn-gold btn-tiny" onClick={onNext}>Далее</button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
//  ЭКРАН ЗАГРУЗКИ — ввод ника + кинематографика
// ============================================================
const LOADING_PHRASES = [
  'Пробуждаем древних героев…',
  'Куём мечи в горниле войны…',
  'Собираем армии Эрадона…',
  'Открываем врата Алтаря…',
  'Считаем золото в сокровищнице…',
  'Вызываем духов павших воинов…',
  'Точим клинки перед битвой…',
  'Читаем пророчество о Лорде…',
];

const LORE_LINES = [
  'Эрадон пал во тьму.',
  'Тысячи воинов погибли.',
  'Но пророчество говорит об одном Лорде…',
  'Том, кто объединит героев.',
  'Том, кто вернёт Свет.',
  'Это — ты.',
  '⚔️ Собирай героев и веди их в бой.',
  '🏰 Отстраивай Замок и открывай новые силы.',
  '🗼 Покоряй Башню и захватывай территории.',
  'Твой путь начинается здесь.',
];

function WelcomeTicketsModal({ pulls, onDone }) {
  const [opened, setOpened] = useState([false, false, false]);
  const allOpened = opened.every(Boolean);

  function openTicket(i) {
    if (opened[i]) return;
    setOpened(prev => { const next = [...prev]; next[i] = true; return next; });
    if (navigator.vibrate) navigator.vibrate(40);
  }

  return (
    <div className="help-modal-overlay">
      <div className="welcome-tickets-sheet">
        <h2 className="welcome-tickets-title">🎁 Дары Алтаря</h2>
        <p className="sheet-desc">Тебе даровано три билета — открой каждый, чтобы узнать, кто откликнется на твой зов</p>

        <div className="welcome-tickets-row">
          {pulls.map((hero, i) => {
            const rarity = rarityOf(hero);
            const portrait = HERO_LOCAL[hero.templateId]?.portrait || hero.image;
            return (
              <button
                key={i}
                className={`welcome-ticket ${opened[i] ? 'welcome-ticket-opened' : ''}`}
                style={{ '--rarity-color': rarity.color, '--rarity-glow': rarity.glow }}
                onClick={() => openTicket(i)}
                disabled={opened[i]}
              >
                {!opened[i] ? (
                  <>
                    <span className="welcome-ticket-icon">⚜️</span>
                    <span className="welcome-ticket-label">Открыть</span>
                  </>
                ) : (
                  <>
                    <div className="welcome-ticket-portrait">
                      <img src={portrait} alt={hero.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
                    </div>
                    <p className="welcome-ticket-name">{hero.name}</p>
                  </>
                )}
              </button>
            );
          })}
        </div>

        {allOpened && (
          <button className="btn btn-gold" style={{marginTop:16}} onClick={onDone}>Начать путь ⚔️</button>
        )}
      </div>
    </div>
  );
}

function IntroScreen({ onEnter }) {
  const [phase, setPhase]       = useState('lore');    // lore | form | loading | done
  const [loreIdx, setLoreIdx]   = useState(0);
  const [nick, setNick]         = useState('');
  const [nickErr, setNickErr]   = useState('');
  const [gender, setGender]     = useState('male');
  const [loadMsg, setLoadMsg]   = useState(LOADING_PHRASES[0]);
  const [loadPct, setLoadPct]   = useState(0);
  const [msgIdx, setMsgIdx]     = useState(0);

  // Лоровые фразы — листаются автоматически
  useEffect(() => {
    if (phase !== 'lore') return;
    if (loreIdx >= LORE_LINES.length) { setPhase('form'); return; }
    const t = setTimeout(() => setLoreIdx(i => i + 1), loreIdx === 0 ? 600 : 1200);
    return () => clearTimeout(t);
  }, [loreIdx, phase]);

  // Прогресс-бар и сообщения при загрузке
  useEffect(() => {
    if (phase !== 'loading') return;
    const msgTimer = setInterval(() => {
      setMsgIdx(i => {
        const next = (i + 1) % LOADING_PHRASES.length;
        setLoadMsg(LOADING_PHRASES[next]);
        return next;
      });
    }, 700);
    const pctTimer = setInterval(() => {
      setLoadPct(p => {
        if (p >= 100) { clearInterval(pctTimer); return 100; }
        return p + Math.random() * 18;
      });
    }, 400);
    return () => { clearInterval(msgTimer); clearInterval(pctTimer); };
  }, [phase]);

  // Когда бар дошёл до 100 — вызываем onEnter
  useEffect(() => {
    if (loadPct >= 100 && phase === 'loading') {
      setTimeout(() => { setPhase('done'); onEnter(nick.trim(), gender); }, 400);
    }
  }, [loadPct, phase, nick, onEnter]);

  function handleSubmit() {
    const n = nick.trim();
    if (!n) { setNickErr('Введи имя Лорда!'); return; }
    if (n.length < 2) { setNickErr('Слишком короткое имя'); return; }
    if (n.length > 18) { setNickErr('Не более 18 символов'); return; }
    setNickErr('');
    if (navigator.vibrate) navigator.vibrate([60, 30, 60]);
    setPhase('loading');
    setLoadPct(0);
  }

  return (
    <div className="intro-screen">
      {/* Фоновая фотография (положи файл в public/images/ui/loading-background.jpg) */}
      <img
        className="intro-bg-photo"
        src="/images/ui/loading-background.jpg"
        alt=""
        onError={e => { e.target.style.display = 'none'; }}
      />

      {/* Фоновые частицы */}
      <div className="intro-embers">
        {Array.from({ length: 20 }, (_, i) => (
          <span key={i} className="intro-ember"
            style={{ left:`${Math.random()*100}%`, animationDelay:`${i*0.4}s`, animationDuration:`${5+Math.random()*5}s` }} />
        ))}
      </div>

      {/* Логотип */}
      <div className={`intro-logo ${phase !== 'lore' ? 'intro-logo-small' : ''}`}>
        <h1 className="intro-game-title">Age of<br/>Blood</h1>
        <p className="intro-game-sub">⚔ Battle for Eradon ⚔</p>
      </div>

      {/* Лоровые фразы */}
      {phase === 'lore' && (
        <div className="intro-lore">
          {LORE_LINES.slice(0, loreIdx).map((line, i) => (
            <p key={i} className={`intro-lore-line ${i === loreIdx - 1 ? 'intro-lore-new' : 'intro-lore-old'}`}>
              {line}
            </p>
          ))}
          <button className="intro-skip-btn" onClick={() => { setLoreIdx(LORE_LINES.length); }}>
            Пропустить ›
          </button>
        </div>
      )}

      {/* Форма ввода ника */}
      {phase === 'form' && (
        <div className="intro-form">
          <div className="intro-scroll-wrap">
            <div className="intro-scroll">
              <p className="intro-scroll-title">⚜ Пророчество исполняется ⚜</p>
              <p className="intro-scroll-desc">
                Великий воин, назови себя.<br/>
                Имя твоё будет высечено в камне Эрадона.
              </p>

              <div className="intro-input-wrap">
                <span className="intro-input-crown">👑</span>
                <input
                  className={`intro-input ${nickErr ? 'intro-input-error' : ''}`}
                  type="text"
                  placeholder="Имя Лорда…"
                  maxLength={18}
                  value={nick}
                  onChange={e => { setNick(e.target.value); setNickErr(''); }}
                  onKeyDown={e => e.key === 'Enter' && handleSubmit()}
                  autoFocus
                />
              </div>
              {nickErr && <p className="intro-nick-err">{nickErr}</p>}
              <p className="intro-input-hint">{nick.length}/18</p>

              <div className="intro-gender-row">
                <button type="button"
                  className={`intro-gender-btn ${gender==='male'?'intro-gender-active':''}`}
                  onClick={() => setGender('male')}>♂ Мужской</button>
                <button type="button"
                  className={`intro-gender-btn ${gender==='female'?'intro-gender-active':''}`}
                  onClick={() => setGender('female')}>♀ Женский</button>
              </div>

              <button className="intro-enter-btn" onClick={handleSubmit}>
                <span>Войти в Эрадон</span>
                <span className="intro-enter-arrow">⚔</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Загрузка */}
      {phase === 'loading' && (
        <div className="intro-loading">
          <div className="intro-loading-sword">⚔️</div>
          <p className="intro-loading-msg">{loadMsg}</p>
          <div className="intro-bar-wrap">
            <div className="intro-bar-fill" style={{ width: `${Math.min(100, loadPct)}%` }} />
          </div>
          <p className="intro-loading-pct">{Math.min(100, Math.floor(loadPct))}%</p>
          <p className="intro-loading-lord">Лорд {nick} входит в Эрадон…</p>
        </div>
      )}
    </div>
  );
}

// ============================================================
//  ЕЖЕДНЕВНЫЙ ВХОД — модалка с календарём 7 дней
// ============================================================
const DAILY_REWARDS_UI = [
  { day:1, icon:'🪙', text:'100 🪙' },
  { day:2, icon:'🪵', text:'150🪙+100🪵' },
  { day:3, icon:'💎', text:'200🪙+5💎' },
  { day:4, icon:'🪨', text:'250🪙+150🪵+100🪨' },
  { day:5, icon:'💎', text:'300🪙+10💎' },
  { day:6, icon:'💎', text:'400🪙+10💎' },
  { day:7, icon:'👑', text:'600🪙+40💎' },
];

function DailyLoginModal({ streak, onClaim, onClose }) {
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet daily-modal" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="daily-title">🎁 Ежедневный вход</h3>
        <p className="sheet-desc" style={{textAlign:'center'}}>Заходи каждый день — награда растёт всю неделю!</p>
        <div className="daily-grid">
          {DAILY_REWARDS_UI.map(d => {
            const isToday = d.day === streak;
            const past    = d.day < streak;
            return (
              <div key={d.day} className={`daily-cell ${past?'daily-cell-past':''} ${isToday?'daily-cell-today':''}`}>
                <span className="daily-cell-icon">{d.icon}</span>
                <span className="daily-cell-day">День {d.day}</span>
                <span className="daily-cell-reward">{d.text}</span>
                {past && <span className="daily-cell-check">✓</span>}
              </div>
            );
          })}
        </div>
        <button className="btn btn-gold" onClick={onClaim}>Забрать награду за день {streak}</button>
      </div>
    </div>
  );
}

// ============================================================
//  ЭКРАН ОФЛАЙН-ДОХОДА
// ============================================================
function OfflineIncomeModal({ offline, onClose }) {
  const hrs = Math.floor(offline.awaySeconds / 3600);
  const mins = Math.floor((offline.awaySeconds % 3600) / 60);
  const timeLabel = hrs > 0 ? `${hrs} ч ${mins} мин` : `${mins} мин`;

  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="daily-title">💤 Пока тебя не было…</h3>
        <p className="sheet-desc" style={{textAlign:'center'}}>Ты отсутствовал {timeLabel}. Твои владения продолжали работать:</p>
        <div className="offline-rewards">
          {offline.gold > 0     && <div className="offline-reward-row"><span>🪙</span><b>+{fmt(offline.gold)}</b></div>}
          {offline.wood > 0     && <div className="offline-reward-row"><span>🪵</span><b>+{fmt(offline.wood)}</b></div>}
          {offline.stone > 0    && <div className="offline-reward-row"><span>🪨</span><b>+{fmt(offline.stone)}</b></div>}
          {offline.crystals > 0 && <div className="offline-reward-row"><span>💎</span><b>+{fmt(offline.crystals)}</b></div>}
        </div>
        <button className="btn btn-gold" onClick={onClose}>Забрать</button>
      </div>
    </div>
  );
}

const LORD_XP_PER_BATTLE = 25;

function buildBattleOutcomeCtx(data, mode) {
  const won = data.result?.winner === 'A';
  return {
    mode,
    rewards: (won || mode === 'pvp') ? data.reward : null,
    lordXp: won ? LORD_XP_PER_BATTLE : 0,
    heroDust: won ? 2 : 0,
    chestDrop: data.chestDrop || null,
    isNewFloor: !!data.isNewFloor,
    floor: data.battleMeta?.floor ?? data.floor,
    isBoss: data.battleMeta?.isBoss,
    pvpOutcome: data.pvpOutcome || null,
  };
}

function towerOutcomeCtx(towerResult) {
  if (!towerResult) return null;
  return buildBattleOutcomeCtx(
    {
      ...towerResult,
      floor: towerResult.floor,
      battleMeta: { ...towerResult.battleMeta, floor: towerResult.floor, isBoss: towerResult.floor % 10 === 0 },
    },
    'tower',
  );
}

export default function App() {
  const [user, setUser]             = useState(null);
  const [lordNick, setLordNick]     = useState(() => localStorage.getItem('eradon_nick') || '');
  const [introShown, setIntroShown] = useState(() => !!localStorage.getItem('eradon_nick'));
  const [activeTab, setActiveTab]   = useState('home');
  const [castleSubView, setCastleSubView] = useState(null); // null | 'altar'
  const [error, setError] = useState('');
  const [lastPulls, setLastPulls] = useState(null);
  const [battleResult, setBattleResult] = useState(null);
  const [battleMeta, setBattleMeta] = useState(null);
  const [battleOutcomeCtx, setBattleOutcomeCtx] = useState(null);
  const [soonModal, setSoonModal] = useState(null);
  const [showMail, setShowMail] = useState(false);
  const [autoBattleResult, setAutoBattleResult] = useState(null);
  const [opponentName, setOpponentName] = useState('');
  const [starterPulls, setStarterPulls] = useState(null);
  const [offlineIncome, setOfflineIncome] = useState(null);
  const [showDaily, setShowDaily]     = useState(false);
  const [claimingQuestId, setClaimingQuestId] = useState(null);
  const [claimingDaily, setClaimingDaily] = useState(false);

  // ---------- Снаряжение, профиль, отряд ----------
  const [equipped,    setEquipped]    = useState({ weapon:null, armor:null, helm:null, boots:null, ring:null, amulet:null });
  const [inventory,   setInventory]   = useState([]);
  const [equipmentCatalog, setEquipmentCatalog] = useState([]);
  const [activeSquad, setActiveSquadRaw] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('eradon_squad'));
      if (Array.isArray(saved) && saved.length === 3) return saved;
    } catch {}
    return [null, null, null];
  });
  function setActiveSquad(next) {
    setActiveSquadRaw(prev => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      localStorage.setItem('eradon_squad', JSON.stringify(resolved));
      return resolved;
    });
  }
  const [wins,        setWins]        = useState(0);
  const [losses,      setLosses]      = useState(0);
  const [towerResult,     setTowerResult]      = useState(null);
  // ---------- Витрина замка ----------
  const [displaySlots, setDisplaySlots] = useState({});
  const [lord, setLord] = useState({ level: 1, xp: 0, xpToNext: 100 });
  const [expedition, setExpedition] = useState({ active: false, readyAt: null, ready: false });
  const [expeditionTimeLeft, setExpeditionTimeLeft] = useState('');

  const syncExpeditionFromUser = useCallback((u) => {
    const exp = u?.expedition;
    if (!exp?.active) {
      setExpedition({ active: false, readyAt: null, ready: false });
      return;
    }
    setExpedition({
      active: true,
      readyAt: exp.readyAt,
      ready: !!exp.ready || Date.now() >= exp.readyAt,
    });
  }, []);
  const [localBonus, setLocalBonus] = useState(() => {
    try {
      const saved = localStorage.getItem('eradon_local_bonus');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return { gold: 0, crystals: 0 };
  });
  const [resourceFloats, setResourceFloats] = useState([]);
  const prevResourcesRef = useRef(null);

  const userId = useMemo(() => getUserId(), []);
  const tutorialStep = user?.tutorialStep ?? -1;
  const showTutorial = user && !starterPulls && tutorialStep >= 0 && tutorialStep < TUTORIAL_STEPS.length;
  const dailyQuests = user?.dailyQuests || [];

  const reportError = useCallback((e) => setError(normalizeAppError(e)), []);
  const navigate = useCallback((key) => { setActiveTab(key); setCastleSubView(null); }, []);
  const navigateTo = useCallback((key, subView = null) => {
    setActiveTab(key);
    setCastleSubView(subView);
  }, []);
  const goToCastleUpgrade = useCallback(() => { setActiveTab('castle'); setCastleSubView(null); }, []);

  const progressGoals = useMemo(() => {
    if (!user) return null;
    return computeProgressGoals({
      user,
      activeSquad,
      tutorialStep,
      showTutorial,
    });
  }, [user, activeSquad, tutorialStep, showTutorial]);

  const profile = getTelegramProfile();

  const loadUser = useCallback(async () => {
    try {
      const ref = getReferralFromStartParam();
      const data = await api('/api/init', { userId, profile, ref });
      setUser(data.user);
      setWins(data.user?.wins || 0);
      setLosses(data.user?.losses || 0);
      if (data.equipmentCatalog?.length) setEquipmentCatalog(data.equipmentCatalog);
      if (data.starterPulls) setStarterPulls(data.starterPulls);
      if (data.offline) setOfflineIncome(data.offline);
      if (data.user && !data.user.dailyClaimedToday && !data.starterPulls) {
        // Показываем дневной вход только когда обучение не активно (иначе окна накладываются
        // друг на друга: обучение сверху + суточная награда снизу). Если обучение ещё идёт —
        // модалка появится сама после его завершения (см. эффект ниже).
        const tStep = data.user.tutorialStep ?? -1;
        const tutorialPending = tStep >= 0 && tStep < TUTORIAL_STEPS.length;
        if (!tutorialPending) setShowDaily(true);
      }
    } catch (e) {
      reportError(e);
    }
  }, [userId]);

  useEffect(() => { loadUser(); }, [loadUser]);

  // Как только обучение завершилось (пройдено или пропущено) — показываем суточную
  // награду, если её ещё не забирали. Гарантирует порядок: сначала обучение, потом бонус.
  const prevShowTutorialRef = useRef(false);
  useEffect(() => {
    if (prevShowTutorialRef.current && !showTutorial && user && !starterPulls && !user.dailyClaimedToday) {
      setShowDaily(true);
    }
    prevShowTutorialRef.current = showTutorial;
  }, [showTutorial, user, starterPulls]);

  useEffect(() => {
    if (!showTutorial) return;
    const nav = [
      { tab: 'castle', subView: 'altar' },
      { tab: 'battle', subView: null },
      { tab: 'battle', subView: null },
      { tab: 'heroes', subView: null },
      { tab: 'events', subView: null },
    ];
    const cfg = nav[tutorialStep];
    if (!cfg) return;
    setActiveTab(cfg.tab);
    setCastleSubView(cfg.subView);
  }, [showTutorial, tutorialStep]);

  useEffect(() => {
    if (tutorialStep !== 1) return;
    if (activeSquad.filter(Boolean).length >= 1) {
      api('/api/tutorial/advance', { userId }).then((d) => setUser(d.user)).catch(() => {});
    }
  }, [tutorialStep, activeSquad, userId]);

  useEffect(() => {
    api('/api/equipment/catalog').then(d => setEquipmentCatalog(d.recipes || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    const catalog = equipmentCatalog.length ? equipmentCatalog : EQUIPMENT_CATALOG_LOCAL;
    const resolved = resolveEquipmentFromUser(user, catalog);
    setEquipped(resolved.equipped);
    setInventory(resolved.inventory);
  }, [user, equipmentCatalog]);

  const activeEquipmentCatalog = equipmentCatalog.length ? equipmentCatalog : EQUIPMENT_CATALOG_LOCAL;

  useEffect(() => {
    const t = setInterval(() => {
      api(`/api/user/${userId}`).then(d => {
        setUser(d.user);
        setWins(d.user?.wins || 0);
        setLosses(d.user?.losses || 0);
      }).catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, [userId]);

  useEffect(() => {
    if (user) syncExpeditionFromUser(user);
  }, [user, syncExpeditionFromUser]);

  // ---------- Таймер похода (Маяк героев) ----------
  useEffect(() => {
    if (!expedition.active || expedition.ready) return;
    const t = setInterval(() => {
      const msLeft = expedition.readyAt - Date.now();
      if (msLeft <= 0) {
        setExpedition(prev => ({ ...prev, ready: true }));
        setExpeditionTimeLeft('00:00:00');
        clearInterval(t);
        return;
      }
      const h = Math.floor(msLeft / 3_600_000);
      const m = Math.floor((msLeft % 3_600_000) / 60_000);
      const s = Math.floor((msLeft % 60_000) / 1000);
      setExpeditionTimeLeft(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
    }, 1000);
    return () => clearInterval(t);
  }, [expedition.active, expedition.ready, expedition.readyAt]);

  async function startExpedition() {
    setError('');
    try {
      const data = await api('/api/expedition/start', { userId });
      setUser(data.user);
    } catch (e) {
      reportError(e);
    }
  }

  async function claimExpedition() {
    setError('');
    try {
      const data = await api('/api/expedition/claim', { userId });
      setUser(data.user);
    } catch (e) {
      reportError(e);
    }
  }

  // ---------- Опыт Лорда (серверный — сохраняется в KV / game-data.json) ----------
  async function addLordXp(rawAmount) {
    if (!userId || !rawAmount) return;
    try {
      const data = await api('/api/lord/add-xp', { userId, amount: rawAmount });
      if (data.user) setUser(data.user);
      if (data.lord) setLord(data.lord);
    } catch (e) {
      reportError(e);
    }
  }

  useEffect(() => {
    if (user?.lord) setLord(user.lord);
  }, [user?.id, user?.lord?.level, user?.lord?.xp]);

  useEffect(() => {
    try {
      localStorage.setItem('eradon_local_bonus', JSON.stringify(localBonus));
    } catch { /* ignore */ }
  }, [localBonus]);

  const displayResources = useMemo(() => {
    if (!user) return null;
    const res = user.resources || {};
    return {
      ...res,
      gold: (res.gold || 0) + localBonus.gold,
      crystals: (res.crystals || 0) + localBonus.crystals,
      goldCap: user.goldCap || 0,
    };
  }, [user, localBonus.gold, localBonus.crystals]);

  useEffect(() => {
    if (!displayResources) return;
    if (!prevResourcesRef.current) {
      prevResourcesRef.current = displayResources;
      return;
    }
    const keys = ['gold', 'wood', 'stone', 'crystals'];
    const spawned = [];
    keys.forEach((key) => {
      const delta = (displayResources[key] || 0) - (prevResourcesRef.current[key] || 0);
      if (delta > 0.5) {
        spawned.push({
          id: `${key}-${Date.now()}-${Math.random()}`,
          key,
          amount: delta,
          x: 10 + Math.random() * 80,
          y: 14 + Math.random() * 10,
        });
      }
    });
    if (spawned.length) {
      setResourceFloats((prev) => [...prev, ...spawned]);
      spawned.forEach((entry) => {
        setTimeout(() => {
          setResourceFloats((prev) => prev.filter((x) => x.id !== entry.id));
        }, 1500);
      });
    }
    prevResourcesRef.current = displayResources;
  }, [displayResources]);

  async function maybeAdvanceTutorial(expectedStep) {
    if ((user?.tutorialStep ?? -1) !== expectedStep) return;
    try {
      const data = await api('/api/tutorial/advance', { userId });
      setUser(data.user);
    } catch { /* ignore */ }
  }

  async function skipTutorial() {
    try {
      const data = await api('/api/tutorial/skip', { userId });
      setUser(data.user);
    } catch { /* ignore */ }
  }

  async function advanceTutorialManual() {
    try {
      const data = await api('/api/tutorial/advance', { userId });
      setUser(data.user);
    } catch { /* ignore */ }
  }

  async function claimQuest(questId) {
    setClaimingQuestId(questId);
    try {
      const data = await api('/api/quests/claim', { userId, questId });
      setUser(data.user);
      await maybeAdvanceTutorial(4);
    } catch (e) {
      setError(normalizeAppError(e));
    } finally {
      setClaimingQuestId(null);
    }
  }

  // ---------- API-действия ----------
  async function handleSummon(count) {
    setError('');
    try {
      const data = await api('/api/summon', { userId, count });
      setUser(data.user);
      setLastPulls(data.pulls);
      await maybeAdvanceTutorial(0);
    } catch (e) {
      setError(normalizeAppError(e));
    }
  }

  async function handleLevelUp(heroUid) {
    try {
      const data = await api('/api/hero/levelup', { userId, heroUid });
      setUser(data.user);
      await maybeAdvanceTutorial(3);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleSkillUp(heroUid, slot) {
    try {
      const data = await api('/api/hero/skill/upgrade', { userId, heroUid, slot });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleAllocateExpertise(heroUid, stat) {
    try {
      const data = await api('/api/hero/expertise/allocate', { userId, heroUid, stat });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleResetExpertise(heroUid) {
    try {
      const data = await api('/api/hero/expertise/reset', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleStarUp(heroUid) {
    try {
      const data = await api('/api/hero/star-up', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleFuse(heroUid) {
    try {
      const data = await api('/api/hero/fuse', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleDestroy(templateId, amount) {
    try {
      const data = await api('/api/backpack/destroy', { userId, templateId, amount });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleExpandBackpack() {
    try {
      const data = await api('/api/backpack/expand', { userId });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handlePve(heroUids, focusTargetName, floor, battleId) {
    try {
      const data = await api('/api/battle/pve', { userId, heroUids, focusTargetName, floor, battleId });
      setUser(data.user);
      setBattleResult(data.result);
      setBattleMeta(data.battleMeta || null);
      setBattleOutcomeCtx(buildBattleOutcomeCtx(data, 'pve'));
      setOpponentName('');
      addLordXp(LORD_XP_PER_BATTLE);
      if (data.result.winner === 'A') setWins(w => w+1); else setLosses(l => l+1);
      await maybeAdvanceTutorial(2);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handlePvp(heroUids, pvpSessionId) {
    try {
      const data = await api('/api/battle/pvp', { userId, heroUids, pvpSessionId });
      setUser(data.user);
      setBattleResult(data.result);
      setBattleMeta(data.battleMeta || null);
      setBattleOutcomeCtx(buildBattleOutcomeCtx(data, 'pvp'));
      setOpponentName(data.opponentName);
      addLordXp(LORD_XP_PER_BATTLE);
      if (data.result.winner === 'A') setWins(w => w+1); else setLosses(l => l+1);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleAutoPve(heroUids, focusTargetName, floor, battleId) {
    try {
      const data = await api('/api/battle/pve-auto', { userId, heroUids, focusTargetName, floor, battleId });
      setUser(data.user);
      setAutoBattleResult(data);
      addLordXp(LORD_XP_PER_BATTLE * Math.max(1, data.battlesWon));
      if (data.battlesWon > 0) setWins((w) => w + 1);
      else setLosses((l) => l + 1);
      await maybeAdvanceTutorial(2);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleDailyClaim() {
    if (claimingDaily) return;
    setClaimingDaily(true);
    try {
      const data = await api('/api/daily/claim', { userId });
      setUser(data.user);
      setShowDaily(false);
    } catch (e) { setError(normalizeAppError(e)); }
    finally { setClaimingDaily(false); }
  }

  function handleIntroEnter(nick, gender) {
    localStorage.setItem('eradon_nick', nick);
    localStorage.setItem('eradon_gender', gender || 'male');
    setLordNick(nick);
    setIntroShown(true);
  }

  if (!introShown) {
    return <IntroScreen onEnter={handleIntroEnter} />;
  }

  if (!user) {
    return (
      <div className="loading-screen">
        <img className="loading-screen__bg" src="/images/ui/loading-background.jpg" alt="" />
        <div className="loading-screen__panel">
          <div className="ls-sword">⚔️</div>
          <p className="ls-text">Загружаем замок, {lordNick || 'воин'}…</p>
          {error && (
            <>
              <p className="loading-screen__error">{typeof error === 'string' ? error : error?.message}</p>
              <p className="loading-screen__hint">Запустите бэкенд: <code>cd backend && node server.js</code></p>
              <button type="button" className="btn btn-gold loading-screen__retry" onClick={() => { setError(''); loadUser(); }}>
                Повторить
              </button>
            </>
          )}
          {!error && (
            <div className="ls-dots"><span /><span /><span /></div>
          )}
        </div>
      </div>
    );
  }

  const inBattle = !!(battleResult || autoBattleResult || towerResult);
  const sceneKey = (() => {
    if (activeTab === 'castle' && castleSubView) {
      const castleScenes = { altar: 'altar', forge: 'forge', upgrades: 'upgrades', display: 'display', institute: 'institute' };
      return castleScenes[castleSubView] || 'castle';
    }
    if (activeTab === 'battle' && !inBattle) return 'battle-lobby';
    return activeTab;
  })();
  const scene = SCENE_META[sceneKey] || SCENE_META.castle;

  // ── Башня ──
  async function handleTowerFight(floor, heroUids, focusTargetName, battleId) {
    try {
      const data = await api('/api/tower/fight', { userId, floor, heroUids, focusTargetName, battleId });
      setUser(data.user);
      setTowerResult(data);
      addLordXp(LORD_XP_PER_BATTLE);
      if (data.result.winner === 'A') setWins(w => w+1); else setLosses(l => l+1);
    } catch (e) { setError(normalizeAppError(e)); }
  }
  function resetTowerResult() { setTowerResult(null); }

  // ── Шахты ──
  async function territoryAttack(slotKey, resType, slotIndex) {
    const heroUids = activeSquad.filter(Boolean).length > 0
      ? activeSquad.filter(Boolean)
      : user.heroes.slice(0, 3).map(h => h.uid);
    if (!heroUids.length) { setError('Выбери героев в отряд на главной!'); return; }
    try {
      const data = await api('/api/territory/attack', { userId, slotKey, resType, slotIndex, heroUids });
      setUser(data.user);
      if (data.captured) {
        addLordXp(20);
      }
    } catch(e) { setError(normalizeAppError(e)); }
  }

  async function territoryCollect(slotKey) {
    try {
      const data = await api('/api/territory/collect', { userId, slotKey });
      setUser(data.user);
    } catch(e) { setError(normalizeAppError(e)); }
  }

  async function territoryRelease(slotKey) {
    try {
      const data = await api('/api/territory/release', { userId, slotKey });
      setUser(data.user);
    } catch(e) { setError(normalizeAppError(e)); }
  }

  async function territoryExpand(resType) {
    try {
      const data = await api('/api/territory/expand', { userId, resType });
      setUser(data.user);
    } catch(e) { setError(normalizeAppError(e)); }
  }

  // ── Магазин ──
  function handleShopBuy(pkg) {
    if (pkg.give.summonCards) setUser(prev => ({ ...prev, resources: { ...prev.resources, summonCards: (prev.resources.summonCards || 0) + pkg.give.summonCards } }));
    if (pkg.give.crystals) setLocalBonus(b => ({ ...b, crystals: b.crystals + pkg.give.crystals }));
    if (pkg.give.gold)     setLocalBonus(b => ({ ...b, gold:     b.gold     + pkg.give.gold }));
    if (pkg.give.wood)     setUser(prev => ({ ...prev, resources: { ...prev.resources, wood: prev.resources.wood + pkg.give.wood } }));
    if (pkg.give.stone)    setUser(prev => ({ ...prev, resources: { ...prev.resources, stone: prev.resources.stone + pkg.give.stone } }));
    if (pkg.give.xp)       addLordXp(pkg.give.xp);
    // Списываем цену
    const priceKey = Object.keys(pkg.price)[0];
    const priceVal = Object.values(pkg.price)[0];
    if (priceKey === 'gold')     setLocalBonus(b => ({ ...b, gold:     b.gold     - priceVal }));
    if (priceKey === 'crystals') setLocalBonus(b => ({ ...b, crystals: b.crystals - priceVal }));
  }

  // ── Квест: проверяем героев 3+ ──
  // (перенесено выше, до раннего return)

  const equipBonus = calcEquipBonus(equipped);
  const equipSpecials = calcEquipSpecials(equipped);
  const power = user.heroes.reduce(
    (sum, h) => sum + h.stats.str + h.stats.int + h.stats.sta + h.stats.agi + h.stats.acc,
    0
  ) + Object.values(equipBonus).reduce((s,v)=>s+v,0)*3;
  const lordAvatarSrc = resolveLordAvatar(user, user.heroes);

  async function handleCraft(recipe) {
    try {
      const data = await api('/api/equipment/craft', { userId, recipeId: recipe.id });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e));
      throw e;
    }
  }

  async function handleEquip(item) {
    try {
      const data = await api('/api/equipment/equip', { userId, recipeId: item.id });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e));
      throw e;
    }
  }

  async function handleUnequip(slot) {
    try {
      const data = await api('/api/equipment/unequip', { userId, slot });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e));
      throw e;
    }
  }

  let content;
  if (activeTab === 'home') {
    content = (
      <CastleHubScreen
        onNavigate={navigate}
        onNavigateTo={navigateTo}
        progressGoals={progressGoals}
        onDailyClaim={handleDailyClaim}
        onQuestClaim={claimQuest}
        claimingQuestId={claimingQuestId}
        claimingDaily={claimingDaily}
        lordLevel={lord.level}
        lordNick={lordNick}
        lord={lord}
        lordAvatarSrc={lordAvatarSrc}
        resources={displayResources}
        income={user.income}
        heroes={user.heroes}
        activeSquad={activeSquad}
        onOpenMail={() => setShowMail(true)}
        userId={userId}
        solana={user.solana}
        onUserUpdate={setUser}
      />
    );
  } else if (activeTab === 'castle') {
    const constructionDiscount = user.research?.construction ? user.research.construction * 0.05 : 0;
    const castleRoomBg = (key) => CASTLE_ROOMS.find((r) => r.key === key)?.bg || '/images/backgrounds/home-hub-bg.png';
    const backToHub = () => setCastleSubView(null);

    if (castleSubView === 'altar') {
      content = (
        <AltarPanel
          onSummon={handleSummon}
          onBack={backToHub}
          lastPulls={lastPulls}
          onDismissPulls={() => setLastPulls(null)}
          resources={displayResources}
          summonPity={user.summonPity || 0}
          heroes={user.heroes}
        />
      );
    } else if (castleSubView === 'forge') {
      content = (
        <CastleRoomShell
          titleImg={TAB_ICONS.forge}
          title="Кузница"
          bg={castleRoomBg('forge')}
          roomKey="forge"
          onBack={backToHub}
          helpTitle="Кузница — снаряжение"
        >
          <p className="castle-room__hint">Выбери предмет на столе кузнеца — скрафтай или надень.</p>
          <ForgeTab
            embedded
            recipes={activeEquipmentCatalog}
            resources={displayResources}
            inventory={inventory}
            equipped={equipped}
            onCraft={handleCraft}
            onEquip={handleEquip}
            onUnequip={handleUnequip}
            kuznitsaLevel={user.buildings.kuznitsa.level}
            userId={userId}
            onUserUpdate={setUser}
            lordLevel={lord.level}
            heroes={user.heroes}
          />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'upgrades') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.upgrades} title="Улучшения" bg={castleRoomBg('upgrades')} roomKey="upgrades" onBack={backToHub} helpTitle="Улучшения">
          <p className="castle-room__hint">Качай здания — каждое даёт постоянный бонус.</p>
          {user.constructionQueue?.type === 'castle' && (
            <QueueTimer finishAt={user.constructionQueue.finishAt} label="Прокачка Замка" onSpeedup={async () => {
              try { const data = await api('/api/building/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
            }} resources={displayResources} />
          )}
          <CastleUpgradesSection
            buildings={user.buildings}
            resources={displayResources}
            onUpgrade={async (building) => {
              try { const data = await api('/api/building/upgrade', { userId, building }); setUser(data.user); } catch (e) { reportError(e); }
            }}
            castleLevel={user.castleLevel}
            constructionDiscount={constructionDiscount}
            constructionQueue={user.constructionQueue}
            onSpeedupConstruction={async () => {
              try { const data = await api('/api/building/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
            }}
            onGoCastleUpgrade={goToCastleUpgrade}
          />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'display') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.display} title="Витрина" bg={castleRoomBg('display')} roomKey="display" onBack={backToHub} helpTitle="Витрина героев">
          <CastleDisplaySection heroes={user.heroes} displaySlots={displaySlots} onAssign={(slotId, heroUid) => setDisplaySlots(prev => ({ ...prev, [slotId]: heroUid }))} castleLevel={user.castleLevel} />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'institute') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.institute} title="Институт" bg={castleRoomBg('institute')} roomKey="institute" onBack={backToHub} helpTitle="Институт">
          <InstituteSection userId={userId} resources={displayResources} onUserUpdate={setUser} researchQueue={user.researchQueue} onSpeedupResearch={async () => {
            try { const data = await api('/api/research/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
          }} onGoCastleUpgrade={goToCastleUpgrade} />
        </CastleRoomShell>
      );
    } else {
      content = (
        <CastleHubTab
          onOpenRoom={setCastleSubView}
          onNavigate={navigate}
          onStartExpedition={startExpedition}
          onClaimExpedition={claimExpedition}
          expedition={expedition}
          expeditionTimeLeft={expeditionTimeLeft}
          castleLevel={user.castleLevel}
          resources={displayResources}
          onCastleUpgrade={async () => {
            try { const data = await api('/api/castle/upgrade', { userId }); setUser(data.user); } catch (e) { reportError(e); }
          }}
          constructionQueue={user.constructionQueue}
        />
      );
    }
  } else if (activeTab === 'backpack') {
    content = (
      <BackpackTab
        backpackGrid={user.backpackGrid}
        backpackSlots={user.backpackSlots || 40}
        backpackUsed={user.backpackUsed}
        resources={displayResources}
        equipmentCatalog={activeEquipmentCatalog}
        onExpand={handleExpandBackpack}
      />
    );
  } else if (activeTab === 'heroes') {
    content = <HeroesTab heroes={user.heroes} onLevelUp={handleLevelUp} onSkillUp={handleSkillUp}
                onAllocateExpertise={handleAllocateExpertise} onResetExpertise={handleResetExpertise}
                heroDust={user.heroDust || 0} onStarUp={handleStarUp}
                backpack={user.backpack} backpackItems={user.backpackItems}
                onFuse={handleFuse} onDestroy={handleDestroy}
                resources={displayResources} tutorialPickHero={tutorialStep === 3} />;
  } else if (activeTab === 'battle') {
    content = (
      <BattleTab
        heroes={user.heroes}
        userId={userId}
        pveTier={user.pveTier || 0}
        towerFloor={user.towerFloor || 0}
        season={user.season}
        onUserUpdate={setUser}
        onPve={handlePve}
        onPvp={handlePvp}
        onAutoPve={handleAutoPve}
        onTowerFight={handleTowerFight}
        battleResult={battleResult}
        battleMeta={battleMeta}
        battleOutcomeCtx={battleOutcomeCtx}
        autoBattleResult={autoBattleResult}
        towerResult={towerResult}
        opponentName={opponentName}
        onResetResult={() => { setBattleResult(null); setBattleMeta(null); setBattleOutcomeCtx(null); }}
        onResetAutoBattle={() => setAutoBattleResult(null)}
        onResetTowerResult={resetTowerResult}
        arenaEnergy={user.arenaEnergy}
        arenaEnergyMax={user.arenaEnergyMax}
        msUntilNextArenaEnergy={user.msUntilNextArenaEnergy}
        activeSquad={activeSquad}
        onSquadChange={setActiveSquad}
      />
    );
  } else if (activeTab === 'profile') {
    content = (
      <ProfileTab
        userId={userId}
        lordNick={lordNick}
        lordLevel={lord.level}
        lord={lord}
        power={power}
        equipBonus={equipBonus}
        equipSpecials={equipSpecials}
        equipped={equipped}
        inventory={inventory}
        resources={displayResources}
        buildings={user.buildings}
        heroes={user.heroes}
        lordAvatarTemplateId={user.lordAvatarTemplateId}
        onNavigateForge={() => setActiveTab('forge')}
        onNavigateRating={() => setActiveTab('rating')}
        onNavigateGuild={() => setActiveTab('guild')}
        wins={wins}
        losses={losses}
        referralCount={user.referralCount || 0}
        onLocalReward={(tier) => setLocalBonus(b => ({ gold: b.gold + tier.gold, crystals: b.crystals + tier.crystals }))}
        onUserUpdate={setUser}
        vip={user.vip}
        solana={user.solana}
      />
    );
  } else if (activeTab === 'forge') {
    content = (
      <ForgeTab
        resources={displayResources}
        recipes={activeEquipmentCatalog}
        inventory={inventory}
        equipped={equipped}
        onCraft={handleCraft}
        onEquip={handleEquip}
        onUnequip={handleUnequip}
        kuznitsaLevel={user.buildings.kuznitsa.level}
        userId={userId}
        onUserUpdate={setUser}
        lordLevel={lord.level}
        heroes={user.heroes}
      />
    );
  } else if (activeTab === 'events') {
    content = <EventsTab quests={dailyQuests} onClaim={claimQuest} claimingId={claimingQuestId} />;
  } else if (activeTab === 'shop') {
    content = <ShopTab userId={userId} resources={user.resources} onBuy={handleShopBuy} localBonus={localBonus} onUserUpdate={setUser} vip={user.vip} />;
  } else if (activeTab === 'rating') {
    content = <RatingTab userId={userId} lordNick={lordNick} lord={lord} wins={wins} losses={losses}
                power={power} heroes={user.heroes} pveTier={user.pveTier || 0} towerFloor={user.towerFloor || 0}
                season={user.season} onUserUpdate={setUser} />;
  } else if (activeTab === 'mines') {
    content = <TerritoryTab territory={user.territory} territorySlots={user.territorySlots}
                onAttack={territoryAttack} onCollect={territoryCollect} onRelease={territoryRelease}
                onExpand={territoryExpand} resources={displayResources} />;
  } else if (activeTab === 'guild') {
    content = <GuildTab userId={userId} heroes={user.heroes} />;
  } else if (activeTab === 'chest') {
    content = <ChestTab backpackItems={user.backpackItems} userId={userId} onUserUpdate={setUser} onError={reportError} />;
  } else if (activeTab === 'equipment') {
    content = <ForgeTab resources={displayResources} recipes={activeEquipmentCatalog} inventory={inventory} equipped={equipped}
                onCraft={handleCraft} onEquip={handleEquip} onUnequip={handleUnequip}
                kuznitsaLevel={user.buildings.kuznitsa.level}
                userId={userId} onUserUpdate={setUser} lordLevel={lord.level} heroes={user.heroes} />;
  }

  return (
    <div className={`app ${inBattle ? 'app--in-battle' : ''}`}>
      <div className={`scene-bg scene-${sceneKey} ${activeTab === 'home' || activeTab === 'heroes' || inBattle ? 'scene-bg--hidden' : ''}`}>
        <Embers key={sceneKey} variant={scene.variant} count={scene.count} />
        <TorchFlames preset={sceneKey} />
      </div>

      {starterPulls && (
        <WelcomeTicketsModal pulls={starterPulls} onDone={() => {
          setStarterPulls(null);
          // Суточную награду не включаем здесь: сразу после стартовых героев начинается
          // обучение — оно должно идти первым. Награда появится сама по завершении (см. эффект выше).
          if ((user?.tutorialStep ?? -1) === 0) {
            api('/api/tutorial/advance', { userId }).then((d) => setUser(d.user)).catch(() => {});
          }
        }} />
      )}

      {!starterPulls && !showTutorial && offlineIncome && (
        <OfflineIncomeModal offline={offlineIncome} onClose={() => setOfflineIncome(null)} />
      )}

      {!starterPulls && !offlineIncome && !showTutorial && showDaily && user && !user.dailyClaimedToday && (
        <DailyLoginModal streak={user.loginStreak || 1} onClaim={handleDailyClaim} onClose={() => setShowDaily(false)} />
      )}

      {soonModal && <SoonModal title={soonModal} onClose={() => setSoonModal(null)} />}
      {showMail && <MailModal onClose={() => setShowMail(false)} />}

      {activeTab !== 'home' && displayResources && !inBattle && !(activeTab === 'castle' && castleSubView === 'altar') && (
        <TopPanel
          resources={displayResources}
          income={user.income}
          lord={lord}
          lordNick={lordNick}
          lordAvatarSrc={lordAvatarSrc}
          expedition={expedition}
          expeditionTimeLeft={expeditionTimeLeft}
          onClaimExpedition={claimExpedition}
          heroes={user.heroes}
          activeSquad={activeSquad}
          onGoHome={() => navigate('home')}
        />
      )}

      <ResourceFloatLayer floats={resourceFloats} />

      <div className={`content-area ${activeTab === 'home' ? 'content-area--home' : ''} ${activeTab === 'heroes' ? 'content-area--heroes' : ''} ${activeTab === 'castle' && castleSubView === 'altar' ? 'content-area--altar' : ''} ${activeTab === 'backpack' ? 'content-area--backpack' : ''} ${activeTab === 'battle' && !inBattle ? 'content-area--arena-lobby' : ''} ${inBattle ? 'content-area--battle' : ''}`}>
        {error && !inBattle && (
          <div className={`global-error-wrap${typeof error === 'object' && error.action ? ' global-error-wrap--actionable' : ''}`}>
            <p className="global-error">{typeof error === 'string' ? error : error.message}</p>
            {typeof error === 'object' && error.action === 'castle_upgrade' && (
              <button type="button" className="btn btn-tiny global-error-action" onClick={() => { setError(''); goToCastleUpgrade(); }}>
                🏰 Перейти к улучшению Замка
              </button>
            )}
          </div>
        )}
        <TabTransition tabKey={activeTab}>
          {activeTab !== 'home' && !inBattle && !(activeTab === 'castle' && castleSubView) && (
            <TabBackBar
              onBack={() => navigate('home')}
              label="На главную"
            />
          )}
          {content}
        </TabTransition>
      </div>

      <BottomNav
        hidden={inBattle}
        active={activeTab}
        onChange={(key) => { setActiveTab(key); setCastleSubView(null); }}
        onSoon={(label) => setSoonModal(label)}
      />

      {showTutorial && (
        <TutorialOverlay
          step={tutorialStep}
          onNext={advanceTutorialManual}
          onSkip={skipTutorial}
        />
      )}
    </div>
  );
}
