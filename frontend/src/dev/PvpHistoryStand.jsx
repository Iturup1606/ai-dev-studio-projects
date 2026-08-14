import React from 'react';
import { I18nProvider, useI18n } from '../i18n';
import { PvpHistoryPanel } from '../tabs/BattleTab';
import '../index.css';

/**
 * Стенд истории боёв арены (только dev, /?stand=pvp).
 *
 * Баг, ради которого стенд заведён: ряд из шести карт с фиксированной шириной
 * занимал 390px при 355px доступных — правая сторона с justify-content:
 * flex-end уезжала влево, карты наезжали друг на друга, а исход в центре
 * прятался под ними. Проверять это надо на узком экране, а живой журнал ещё
 * нужно набить боями.
 */
const hero = (name, power, stars, rarity, templateId) => ({
  name, power, stars, rarity, templateId,
});

const LOG = [
  {
    ts: Date.now() - 60 * 60 * 1000,
    dir: 'attack',
    name: 'Zver',
    won: true,
    ratingDelta: 18,
    myTeam: [
      hero('Candle Acolyte', 4200, 4, 'epic', 'bloodline_militia_spearman'),
      hero('Ash Village Archer', 3100, 3, 'rare', 'bloodline_militia_archer'),
      hero('Grove Medic', 2600, 5, 'legendary', 'bloodline_militia_healer'),
    ],
    foeTeam: [
      hero('Bone Scorpion', 3900, 4, 'epic', 'varkhan_world_devourer'),
      hero('Mawborn', 3400, 3, 'rare', 'bloodline_militia_spearman'),
      hero('Dread Herald', 2900, 5, 'mythic', 'bloodline_militia_archer'),
    ],
    myPower: 9900,
    foePower: 10200,
  },
  {
    ts: Date.now() - 3 * 60 * 60 * 1000,
    dir: 'attack',
    name: 'Miyamoto Musashi',
    won: false,
    ratingDelta: -12,
    myTeam: [
      hero('Candle Acolyte', 4200, 4, 'epic', 'bloodline_militia_spearman'),
      hero('Ash Village Archer', 3100, 3, 'rare', 'bloodline_militia_archer'),
      null,
    ].filter(Boolean),
    foeTeam: [
      hero('Void Sovereign', 5200, 5, 'mythic', 'varkhan_world_devourer'),
      hero('Crimson Widow', 4100, 4, 'legendary', 'bloodline_militia_healer'),
      hero('Hollow Priest', 3800, 4, 'epic', 'bloodline_militia_archer'),
    ],
    myPower: 7300,
    foePower: 13100,
  },
  // Запись старого формата — без составов: должна остаться прежней строкой.
  { ts: Date.now() - 26 * 60 * 60 * 1000, dir: 'attack', name: 'Токарь', won: true },
];

export default function PvpHistoryStand() {
  return (
    <I18nProvider initialLocale="ru">
      <div style={{ minHeight: '100vh', background: '#120c08', padding: '12px 10px 32px' }}>
        <StandBody />
      </div>
    </I18nProvider>
  );
}

function StandBody() {
  const { t } = useI18n();
  return <PvpHistoryPanel pvpLog={LOG} t={t} />;
}
