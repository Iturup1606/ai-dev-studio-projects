import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { allianceIcon } from '../utils/allianceAssetsV3';
import './alliance-theme.css';
import './AllianceTechTree.css';

/**
 * «Развитие → Технологии» — рестайл по эталону mockups/tech.html.
 *
 * Панель «Изучено узлов: N» с замком требования Академии и ветки
 * (Бой / Экономика / Поддержка / Босс и осада) аккордеонами: каждая
 * сворачивается и разворачивается по нажатию (просьба владельца), раскрытая
 * показывает узлы, эффект выбранного, чипы стоимости и золотую кнопку
 * «Исследовать». Прежний красный фон выбранного узла убран — общая
 * тёмно-коричневая панель с золотым контуром.
 *
 * Узлы категории идут цепочкой: следующий нельзя изучать, пока не поднят
 * предыдущий. Само правило проверяет сервер по уровню Академии — здесь мы
 * только показываем замок и не даём нажать. Логика прежняя — поменялась
 * только подача.
 */

const CATEGORIES = [
  { id: 'combat', icon: 'technology-combat' },
  { id: 'economy', icon: 'technology-economy' },
  { id: 'support', icon: 'technology-support' },
  { id: 'boss', icon: 'technology-boss-siege' },
];

const COST_ORDER = ['gold', 'wood', 'stone', 'iron', 'crystals'];

/** Стоимость узла с учётом уже поднятых уровней. */
function nodeCost(tech, lvl) {
  const scale = Math.pow(tech.costScale || 1.5, lvl);
  return Object.fromEntries(
    Object.entries(tech.resCost || {}).map(([k, v]) => [k, Math.round(v * scale)]),
  );
}

export default function AllianceTechTree({ guild, config, canManage, busy, error = '', onUpgradeTech }) {
  const { t } = useI18n();
  // null — все категории свёрнуты (владелец просил уметь закрывать).
  const [openCat, setOpenCat] = useState('combat');
  const [pickedId, setPickedId] = useState(null);

  const techTree = config?.techTree || [];
  const academyLvl = guild.buildings?.academy || 0;
  // Ближайший реально заблокированный узел — строка-замок показывается только
  // пока такие есть: раньше «Требуется Академия ур. 5» висела всегда, даже
  // при Академии 5+ (и захардкоженная пятёрка не знала maxLevel Академии).
  const nextLock = techTree
    .filter((x) => (x.requiresAcademy || 0) > academyLvl)
    .reduce((min, x) => Math.min(min, x.requiresAcademy || 0), Infinity);
  const byCat = (id) => techTree.filter((x) => (x.category || 'combat') === id);
  const learned = CATEGORIES.reduce(
    (sum, c) => sum + byCat(c.id).reduce((s, x) => s + (guild.tech?.[x.id] || 0), 0),
    0,
  );

  const openNodes = openCat ? byCat(openCat) : [];
  // Выбранный узел: по умолчанию первый доступный, иначе первый в цепочке.
  const picked = openNodes.find((x) => x.id === pickedId)
    || openNodes.find((x) => (x.requiresAcademy || 0) <= academyLvl && (guild.tech?.[x.id] || 0) < x.maxLevel)
    || openNodes[0];
  const pickedLvl = picked ? (guild.tech?.[picked.id] || 0) : 0;
  const pickedMaxed = picked ? pickedLvl >= picked.maxLevel : false;
  const pickedLocked = picked ? (picked.requiresAcademy || 0) > academyLvl : true;
  const cost = picked && !pickedMaxed ? nodeCost(picked, pickedLvl) : null;

  return (
    <div className="al-tech">
      {/* Панель очков: сколько узлов поднято и что нужно для следующего. */}
      <section className="al-tech__points alt-panel">
        <span className="al-tech__orb al-tech__points-orb">
          <img src={allianceIcon('building-academy')} alt="" aria-hidden />
        </span>
        <span className="al-tech__points-body">
          <b>{t('alliance.dev.techLearned', { n: learned })}</b>
          {Number.isFinite(nextLock) && (
            <em className="alt-lock">{t('alliance.hq.techRequiresAcademy', { n: nextLock })}</em>
          )}
        </span>
      </section>

      <div className="alt-diamond" aria-hidden />

      {CATEGORIES.map((cat) => {
        const nodes = byCat(cat.id);
        const total = nodes.reduce((s, x) => s + (guild.tech?.[x.id] || 0), 0);
        const max = nodes.reduce((s, x) => s + x.maxLevel, 0);
        const open = openCat === cat.id;
        return (
          <section key={cat.id} className={`al-tech__cat${open ? ' is-open' : ''}`}>
            <button
              type="button"
              className="al-tech__cat-head"
              aria-expanded={open}
              onClick={() => { setOpenCat(open ? null : cat.id); setPickedId(null); }}
            >
              <span className="al-tech__orb al-tech__cat-orb">
                <img src={allianceIcon(cat.icon)} alt="" aria-hidden />
              </span>
              <b>{t(`alliance.dev.tech_${cat.id}`)}</b>
              <em>{total} / {max}</em>
              <span className="al-tech__chevron" aria-hidden>{open ? '▴' : '▾'}</span>
            </button>

            {open && (
              <div className="al-tech__body">
                <div className="al-tech__nodes">
                  {nodes.map((tech) => {
                    const lvl = guild.tech?.[tech.id] || 0;
                    const locked = (tech.requiresAcademy || 0) > academyLvl;
                    const maxed = lvl >= tech.maxLevel;
                    return (
                      <button
                        key={tech.id}
                        type="button"
                        className={`al-tech__node${picked?.id === tech.id ? ' is-picked' : ''}${locked ? ' is-locked' : ''}${maxed ? ' is-maxed' : ''}`}
                        onClick={() => setPickedId(tech.id)}
                      >
                        <span className="al-tech__orb al-tech__node-orb">
                          <img src={allianceIcon(cat.icon)} alt="" aria-hidden />
                          {locked && <span className="al-tech__node-lock" aria-hidden>🔒</span>}
                        </span>
                        <span className="al-tech__node-label">
                          {tech.nameKey ? t(tech.nameKey) : tech.name}
                        </span>
                        <b>{lvl} / {tech.maxLevel}</b>
                      </button>
                    );
                  })}
                </div>

                {/* Что даёт узел — прямым текстом и цифрой за уровень. */}
                {picked && (
                  <p className="al-tech__effect">
                    {picked.descKey ? t(picked.descKey) : picked.desc}
                    {picked.perLevel ? <b> +{picked.perLevel}{picked.unit || ''} {t('alliance.dev.perLevel')}</b> : null}
                  </p>
                )}

                {/* Стоимость выбранного узла — чипами всех ресурсов. */}
                <div className="al-tech__cost alt-costs">
                  {picked && !pickedMaxed && cost ? (
                    COST_ORDER.filter((k) => cost[k] > 0).map((k) => (
                      <span
                        key={k}
                        className={`al-tech__cost-cell alt-chip${k === 'crystals' ? ' al-tech__cost-cell--premium' : ''}${(guild.treasury?.[k] || 0) < cost[k] ? ' is-lack' : ''}`}
                      >
                        <ResourceIcon type={k} size="sm" />
                        <b>{fmt(cost[k])}</b>
                      </span>
                    ))
                  ) : (
                    <span className="al-tech__cost-empty">{pickedMaxed ? t('alliance.dev.techMaxed') : t('alliance.dev.techPick')}</span>
                  )}
                </div>

                {/* Ошибка исследования (не хватило казны и т.п.) — рядом с
                    кнопкой, иначе неудача была неотличима от «игра зависла». */}
                {error && <p className="al-tech__error sheet-error">{error}</p>}

                <button
                  type="button"
                  className="al-tech__cta alt-btn alt-btn--gold"
                  disabled={!picked || pickedMaxed || pickedLocked || !canManage || busy}
                  onClick={() => picked && onUpgradeTech(picked.id)}
                >
                  {pickedLocked && picked
                    ? t('alliance.hq.techRequiresAcademy', { n: picked.requiresAcademy })
                    : t('alliance.dev.research')}
                </button>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
