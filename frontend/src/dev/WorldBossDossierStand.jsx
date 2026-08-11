import React from 'react';
import { I18nProvider, useI18n } from '../i18n';
import { BossDossier } from '../tabs/WorldBossTab';
import '../index.css';
import '../tabs/WorldBossTab.css';

/**
 * Стенд досье босса (только dev, /?stand=dossier).
 *
 * Живьём панель ждёт окна события (06/12/18 UTC) и профиля с 3 уровнем Лорда —
 * проверять вёрстку так дороже, чем подставить ответ сервера.
 * Данные — ровно те, что отдаёт backend/world-boss.js (bossDossier + upcoming).
 */
const BOSS = {
  id: 'varkhan_world_devourer',
  name: 'Вархан, Пожиратель Миров',
  dossier: {
    weakTo: 'mage', weakToBonusPct: 35,
    counteredBy: null, counterBonusPct: 18,
    strongAgainst: 'cavalry',
    role: 'tank', element: 'dark', defensePct: 30,
    skills: [
      { name: 'Всепоглощающий укус', nameKey: 'worldBoss.skill.varkhan_bite', desc: 'Тяжёлый удар по одному бойцу, поглощает его защиту.', damagePct: 100, cooldown: 3, tags: ['curse'] },
      { name: 'Печать пустоты', nameKey: 'worldBoss.skill.varkhan_seal', desc: 'Проклятие всему отряду: исцеление почти не помогает.', damagePct: 0, cooldown: 6, tags: ['antiHeal', 'aoe'] },
    ],
    traits: ['steadyDamage', 'dotCapped', 'unkillable'],
  },
};

const UPCOMING = [
  { date: '2026-08-12', id: 'morvella_blood_eclipse', nameKey: 'worldBoss.name.morvella_blood_eclipse', name: 'Морвелла, Кровавое Затмение', art: '/images/monsters/world-boss/morvella_blood_eclipse.webp', weakTo: 'assassin', role: 'mage', element: 'blood' },
  { date: '2026-08-13', id: 'tharos_abyssal_leviathan', nameKey: 'worldBoss.name.tharos_abyssal_leviathan', name: 'Тарос, Левиафан Бездны', art: '/images/monsters/world-boss/tharos_abyssal_leviathan.webp', weakTo: 'archer', role: 'cavalry', element: 'ice' },
  { date: '2026-08-14', id: 'gravemaw_colossus_prime', nameKey: 'worldBoss.name.gravemaw_colossus_prime', name: 'Первородный Колосс Могильной Пасти', art: '/images/monsters/world-boss/gravemaw_colossus_prime.webp', weakTo: 'cavalry', role: 'tank', element: 'earth' },
];

export default function WorldBossDossierStand() {
  return (
    <I18nProvider initialLocale="ru">
      <Body />
    </I18nProvider>
  );
}

function Body() {
  const { t } = useI18n();
  return (
    <div style={{ minHeight: '100vh', background: '#120c08', padding: 12 }}>
      <BossDossier boss={BOSS} upcoming={UPCOMING} t={t} />
    </div>
  );
}
