import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import NavIcon from './NavIcon';
import { allianceIcon } from '../utils/allianceAssetsV3';
import { useStageBox } from './useStageEditor';
import './AllianceStage.css';
import './AllianceTechTree.css';

/**
 * «Развитие → Технологии» (1.9.35).
 *
 * Новый фон несёт только шапку: ниже подвкладок — чёрный холст. Поэтому дерево
 * рисует свои рамки и раскладывается потоком. Категорий четыре, КАЖДАЯ
 * сворачивается и разворачивается по нажатию (просьба владельца: «сделай так,
 * чтоб вкладки бой и так далее сворачивались»), а раскрытая показывает узлы,
 * стоимость всеми четырьмя ресурсами и кнопку исследования.
 *
 * Узлы категории идут цепочкой: следующий нельзя изучать, пока не поднят
 * предыдущий. Само правило проверяет сервер по уровню Академии — здесь мы
 * только показываем замок и не даём нажать.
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

export default function AllianceTechTree({ guild, config, canManage, busy, onUpgradeTech }) {
  const { t } = useI18n();
  const { at, tab } = useStageBox();
  // null — все категории свёрнуты (владелец просил уметь закрывать).
  const [openCat, setOpenCat] = useState('combat');
  const [pickedId, setPickedId] = useState(null);

  const techTree = config?.techTree || [];
  const academyLvl = guild.buildings?.academy || 0;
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
      <div className="al-tech__points al-frame">
        <span className="al-orb al-tech__points-orb">
          <NavIcon src={allianceIcon('building-academy')} alt="" />
        </span>
        <span className="al-tech__points-body">
          <b data-edit-key={`${tab}.techPointsTitle`} data-edit-text="" style={at('techPointsTitle', undefined)}>
            {t('alliance.dev.techLearned', { n: learned })}
          </b>
          <em data-edit-key={`${tab}.techPointsHint`} data-edit-text="" style={at('techPointsHint', undefined)}>
            {t('alliance.hq.techRequiresAcademy', { n: Math.min(5, academyLvl + 1) })}
          </em>
        </span>
      </div>

      {CATEGORIES.map((cat) => {
        const nodes = byCat(cat.id);
        const total = nodes.reduce((s, x) => s + (guild.tech?.[x.id] || 0), 0);
        const max = nodes.reduce((s, x) => s + x.maxLevel, 0);
        const open = openCat === cat.id;
        return (
          <section key={cat.id} className={`al-tech__cat al-frame${open ? ' al-frame--active' : ''}`}>
            <button
              type="button"
              className="al-tech__cat-head"
              aria-expanded={open}
              onClick={() => { setOpenCat(open ? null : cat.id); setPickedId(null); }}
            >
              <span className="al-orb al-tech__cat-orb">
                <NavIcon src={allianceIcon(cat.icon)} alt="" data-edit-key={`${tab}.techRowIcon`} data-edit-inline="" style={at('techRowIcon', undefined)} />
              </span>
              <b data-edit-key={`${tab}.techRowName`} data-edit-text="" style={at('techRowName', undefined)}>
                {t(`alliance.dev.tech_${cat.id}`)}
              </b>
              <em data-edit-key={`${tab}.techRowCount`} data-edit-text="" style={at('techRowCount', undefined)}>{total} / {max}</em>
              <span className="al-tech__chevron" aria-hidden>{open ? '⌃' : '⌄'}</span>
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
                        <span className="al-orb al-tech__node-orb">
                          <NavIcon src={allianceIcon(cat.icon)} alt="" />
                          {locked && <span className="al-tech__node-lock" aria-hidden>🔒</span>}
                        </span>
                        <span className="al-tech__node-label" data-edit-key={`${tab}.techLabel`} data-edit-text="" style={at('techLabel', undefined)}>
                          {tech.nameKey ? t(tech.nameKey) : tech.name}
                        </span>
                        <b>{lvl} / {tech.maxLevel}</b>
                      </button>
                    );
                  })}
                </div>

                {/* Что даёт узел — прямым текстом и цифрой за уровень. */}
                {picked && (
                  <p className="al-tech__effect" data-edit-key={`${tab}.techEffect`} data-edit-text="" style={at('techEffect', undefined)}>
                    {picked.descKey ? t(picked.descKey) : picked.desc}
                    {picked.perLevel ? <b> +{picked.perLevel}{picked.unit || ''} {t('alliance.dev.perLevel')}</b> : null}
                  </p>
                )}

                {/* Стоимость выбранного узла — всеми четырьмя ресурсами. */}
                <div className="al-tech__cost">
                  {picked && !pickedMaxed && cost ? (
                    COST_ORDER.filter((k) => cost[k] > 0).map((k) => (
                      <span key={k} className={`al-tech__cost-cell${k === 'crystals' ? ' al-tech__cost-cell--premium' : ''}`}>
                        <ResourceIcon type={k} size="sm" />
                        <b data-edit-key={`${tab}.techCostNum`} data-edit-text="" style={at('techCostNum', undefined)}>{fmt(cost[k])}</b>
                      </span>
                    ))
                  ) : (
                    <span className="al-tech__cost-empty">{pickedMaxed ? t('alliance.dev.techMaxed') : t('alliance.dev.techPick')}</span>
                  )}
                </div>

                <button
                  type="button"
                  className="al-tech__cta al-btn al-frame al-btn--primary"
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
