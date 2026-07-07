// ── Портреты героев — добавляй новые по мере появления ──
import imgYaroslav      from '../assets/heroes/yaroslav.png';
import imgBronislav     from '../assets/heroes/bronislav.png';
import imgZhdan         from '../assets/heroes/zhdan.png';
import imgIstoma        from '../assets/heroes/istoma.png';
import imgOgneslav      from '../assets/heroes/ogneslav.png';
import imgMlada         from '../assets/heroes/mlada.png';
import imgZvenislava    from '../assets/heroes/zvenislava.png';
import imgVseslav       from '../assets/heroes/vseslav.png';
import imgLedyanayaStrazha from '../assets/heroes/ledyanaya_strazha.png';
import imgSokolinyGlaz  from '../assets/heroes/sokoliny_glaz.png';
import imgBurevoyVeter  from '../assets/heroes/burevoy_veter.png';
import imgStrannikPustoshei from '../assets/heroes/strannik_pustoshei.png';
import imgKlinokRassveta from '../assets/heroes/klinok_rassveta.png';
import imgOgnennyStrazh from '../assets/heroes/ognenny_strazh.png';
import imgPrizrachnyKlinok from '../assets/heroes/prizrachny_klinok.png';
import imgBrynhilda     from '../assets/heroes/brynhilda.png';
import imgBoginiaVoiny  from '../assets/heroes/boginia_voiny.png';
import imgBoginyaBoya   from '../assets/heroes/boginya_boya.png';
import imgKuklovod      from '../assets/heroes/kuklovod.png';
import imgGromovayaPech from '../assets/heroes/gromovaya_pech.png';
import imgZheleznyShon  from '../assets/heroes/zhelezny_shon.png';
import imgMudryMag      from '../assets/heroes/mudry_mag.png';
import imgDevyatihvostaya from '../assets/heroes/devyatihvostaya.png';
import imgRytsarZari    from '../assets/heroes/rytsar_zari.png';
import imgPovelitelHaosa from '../assets/heroes/povelitel_haosa.png';
import imgVedmaChar     from '../assets/heroes/vedma_char.png';
import imgSvetSlavy     from '../assets/heroes/svet_slavy.png';
import imgKorolevaMorgana from '../assets/heroes/koroleva_morgana.png';
import imgKrovavyyBerserk from '../assets/heroes/krovavyy_berserk.png';
import imgBozhestvennyStrazh from '../assets/heroes/bozhestvenny_strazh.png';
import imgPovelitelDrakonov from '../assets/heroes/povelitel_drakonov.png';
import imgHranitelBezdny from '../assets/heroes/hranitel_bezdny.png';
import imgKorolMertvyh  from '../assets/heroes/korol_mertvyh.png';
import imgVladykaShtormov from '../assets/heroes/vladyka_shtormov.png';
import imgKuznechnyGrom from '../assets/heroes/kuznechny_grom.png';
import imgSvetozar        from '../assets/heroes/svetozar.png';
import imgPavshayaPrincessa from '../assets/heroes/pavshaya_princessa.png';
import imgMiroslava       from '../assets/heroes/miroslava.png';
import imgBogYarosti      from '../assets/heroes/bog_yarosti.png';
import imgTihayaSmert     from '../assets/heroes/tihaya_smert.png';

export const HEROES_CATALOG = [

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
    name: 'Серафина Свет',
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
    name: 'Ярослав Гром',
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
    image: imgGromovayaPech,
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
    image: imgBrynhilda,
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
    image: imgBoginiaVoiny,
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
    image: imgKuklovod,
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
    image: imgZheleznyShon,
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
    image: imgMudryMag,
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
    image: imgDevyatihvostaya,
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
    image: imgRytsarZari,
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
    image: imgPovelitelHaosa,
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
    image: imgVedmaChar,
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
    image: imgSvetSlavy,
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
    image: imgKorolevaMorgana,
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
    image: imgPrizrachnyKlinok,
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
    image: imgHranitelBezdny,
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
    image: imgPovelitelDrakonov,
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
    image: imgBozhestvennyStrazh,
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
    image: imgPavshayaPrincessa,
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
    image: imgKrovavyyBerserk,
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
    image: imgKorolMertvyh,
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
    image: imgVladykaShtormov,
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
    image: imgBoginyaBoya,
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
export const BATTLE_PORTRAITS = import.meta.glob('../assets/heroes/battle/*.png', { eager: true, import: 'default' });
export const BATTLE_STANCES = import.meta.glob('../assets/heroes/battle-stance/*.png', { eager: true, import: 'default' });

export function getBattlePortrait(templateId) {
  if (!templateId) return null;
  return BATTLE_PORTRAITS[`../assets/heroes/battle/${templateId}.png`] || null;
}
export function getBattleStance(templateId) {
  if (!templateId) return null;
  return BATTLE_STANCES[`../assets/heroes/battle-stance/${templateId}.png`] || null;
}

export const HERO_LOCAL = Object.fromEntries(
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
export function heroThumbSrc(templateId) {
  if (!templateId) return null;
  const local = HERO_LOCAL[templateId];
  return local?.battlePortrait || local?.portrait || `/images/heroes/${templateId}.png`;
}

/** Боковая боевая стойка для арены / отряда (прозрачный PNG). */
export function heroArenaStanceSrc(templateIdOrHero) {
  const templateId = typeof templateIdOrHero === 'string' ? templateIdOrHero : templateIdOrHero?.templateId;
  if (!templateId) return '/images/heroes/placeholder.png';
  const local = HERO_LOCAL[templateId] || {};
  return local.battleStance || local.battlePortrait || heroThumbSrc(templateId) || '/images/heroes/placeholder.png';
}

export const DEFAULT_LORD_AVATAR_TEMPLATE_ID = 'bronislav';

export function resolveLordAvatarTemplateId(user, heroes) {
  if (user?.lordAvatarTemplateId) return user.lordAvatarTemplateId;
  const first = heroes?.[0];
  if (first?.templateId) return first.templateId;
  return DEFAULT_LORD_AVATAR_TEMPLATE_ID;
}

export function resolveLordAvatar(user, heroes) {
  return heroCodexPortraitSrc(resolveLordAvatarTemplateId(user, heroes));
}

/** Полный рост для пьедестала рейтинга и крупных сцен. */
export function heroLordFullSrc(templateId) {
  const tid = templateId || DEFAULT_LORD_AVATAR_TEMPLATE_ID;
  const local = HERO_LOCAL[tid] || {};
  return local.battlePortrait || local.battleStance || local.portrait || `/images/heroes/${tid}.png`;
}

/** Круглый аватар в списках рейтинга. */
export function heroLordCircleSrc(templateId) {
  const tid = templateId || DEFAULT_LORD_AVATAR_TEMPLATE_ID;
  return heroCodexPortraitSrc(tid) || heroLordFullSrc(tid);
}

export function heroCodexPortraitSrc(templateIdOrHero) {
  const templateId = typeof templateIdOrHero === 'string' ? templateIdOrHero : templateIdOrHero?.templateId;
  const heroObj = typeof templateIdOrHero === 'object' && templateIdOrHero ? templateIdOrHero : null;
  if (!templateId) return heroObj?.image || null;
  const local = HERO_LOCAL[templateId] || {};
  return local.portrait || heroObj?.image || `/images/heroes/${templateId}.png`;
}

/** Подстройка кадрирования портрета в сборнике. */
const CODEX_PORTRAIT_NUDGE = {
  ogneslav: { x: 18 },
  vseslav: { x: 28 },
  yaroslav: { x: 16 },
  gromovaya_pech: { x: 16 },
  brynhilda: { x: 0 },
  kuklovod: { x: 16 },
  burevoy_veter: { x: 0 },
};

export function heroCodexPortraitStyle(templateId) {
  const raw = templateId && CODEX_PORTRAIT_NUDGE[templateId];
  if (!raw) return undefined;
  const cfg = typeof raw === 'number' ? { x: raw } : raw;
  const { x, pos = 'top center', scale = 1 } = cfg;
  const parts = [];
  if (scale !== 1) parts.push(`scale(${scale})`);
  if (x) parts.push(`translateX(-${x}%)`);
  return {
    width: `${100 + (x || 0)}%`,
    maxWidth: 'none',
    height: '100%',
    objectFit: 'cover',
    objectPosition: pos,
    transform: parts.join(' ') || undefined,
    transformOrigin: 'top center',
  };
}

export function catalogCodexFrameClass(hero) {
  const rarity = hero?.rarity || 'common';
  if (rarity === 'gold') return 'gold';
  if (rarity === 'legendary' || rarity === 'purple' || rarity === 'epic') return 'red';
  return 'bronze';
}

export function heroCodexFrameClass(hero) {
  const local = HERO_LOCAL[hero.templateId] || {};
  const rarity = local.rarity || (hero.maxStars > 5 ? 'epic' : 'blue');
  return rarity === 'gold' ? 'gold' : rarity === 'legendary' || rarity === 'epic' ? 'red' : 'bronze';
}
export const CLASS_SYNERGY = {
  'танк':      { strength: 'Огромный запас HP, тянет удары противников на себя', pairsWith: ['маг','лучник','ассасин'], tip: 'Ставь первым в отряд — прикроет хрупких союзников от урона' },
  'маг':       { strength: 'Бьёт по самым незащищённым целям противника',        pairsWith: ['танк'],                   tip: 'Без прикрытия гибнет быстро — держи рядом Танка' },
  'лучник':    { strength: 'Добивает противников с наименьшим остатком HP',      pairsWith: ['танк','маг'],             tip: 'Раскрывается во второй половине боя, когда враги уже ослаблены' },
  'ассасин':   { strength: 'Высокий шанс крита, фокусит ослабленных врагов',     pairsWith: ['танк','маг'],             tip: 'Лучший напарник — Танк, отвлекающий на себя внимание' },
  'конница':   { strength: 'Высокая Ловкость — часто бьёт первым в раунде',      pairsWith: ['маг','лучник'],           tip: 'Открывает бой раньше остальных, задаёт темп' },
  'универсал': { strength: 'Сбалансированные статы без явных слабостей',        pairsWith: ['любой класс'],            tip: 'Хорошо закрывает любую недостающую роль в отряде' },
  'атакер':    { strength: 'Высокий урон в прямом столкновении',                 pairsWith: ['танк'],                   tip: 'Нуждается в прикрытии, чтобы успеть реализовать урон' },
};
