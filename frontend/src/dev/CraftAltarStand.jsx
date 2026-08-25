import React, { useState } from 'react';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import { ConfirmProvider } from '../components/ConfirmDialog';
import ForgeAltar from '../components/ForgeAltar';
import CATALOG from '../data/equipment.json';
import '../index.css';

/**
 * Стенд алтаря ковки (только dev, /?stand=craft).
 *
 * После 2.0.23 цена ковки — это материалы и кровавые рубины, мягких ресурсов
 * в ней нет совсем. Живьём такое проверять дорого: нужен профиль с рубинами и
 * с боссовыми материалами. Стенд берёт НАСТОЯЩИЙ каталог (equipment.json,
 * зеркало серверного) и даёт крутить запас рубинов ползунком — видно и цену,
 * и надпись на кнопке в каждом состоянии.
 */
const RICH_MATERIALS = Object.fromEntries(
  ['iron_ore', 'wood_mat', 'stone_dust', 'beast_leather', 'silver_shard', 'blood_crystal',
    'rune_shard', 'magic_essence', 'boss_heart', 'ancient_seal', 'dragon_shard',
    'dark_relic', 'steady_hand_stone'].map((id) => [id, 999]),
);

export default function CraftAltarStand() {
  const [rubies, setRubies] = useState(5000);
  const [poor, setPoor] = useState(false);
  return (
    <I18nProvider initialLocale="ru">
      <InfoProvider><ConfirmProvider>
        <div style={{ minHeight: '100vh', background: '#120c08', padding: 12 }}>
          <div style={{ color: '#e8d5a8', font: '14px/1.6 system-ui', marginBottom: 10 }}>
            <label>
              Кровавые рубины: <b>{rubies}</b>{' '}
              <input type="range" min="0" max="5000" step="50" value={rubies}
                onChange={(e) => setRubies(Number(e.target.value))} style={{ width: 220 }} />
            </label>
            <label style={{ marginLeft: 16 }}>
              <input type="checkbox" checked={poor} onChange={(e) => setPoor(e.target.checked)} />
              {' '}пустой склад материалов
            </label>
          </div>
          <ForgeAltar
            recipes={CATALOG}
            resources={{ gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0 }}
            materials={poor ? {} : RICH_MATERIALS}
            bloodRubies={rubies}
            kuznitsaLevel={20}
            onCraftRandom={() => Promise.resolve({})}
          />
        </div>
      </ConfirmProvider></InfoProvider>
    </I18nProvider>
  );
}
