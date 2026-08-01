import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import NavIcon from './NavIcon';
import { allianceIcon } from '../utils/allianceAssetsV3';
import { TECHNOLOGIES as L } from './allianceLayoutV3';
import { useStageBox } from './useStageEditor';
import './AllianceStage.css';
import './AllianceTechTree.css';

/**
 * «Развитие → Технологии» по фону development-technologies-fullscreen (1.9.31).
 *
 * Структура задана самим фоном: панель очков сверху, ОДНА раскрытая категория с
 * узлами и связями между ними, под ней три свёрнутые строки. Раскрытая всегда
 * занимает верхний блок — рамки на картинке местами не меняются, поэтому
 * выбранная категория переезжает наверх, а остальные встают в оставшиеся строки
 * в своём порядке.
 *
 * Узлы категории идут цепочкой: следующий нельзя изучать, пока не поднят
 * предыдущий (требование пакета). Само правило проверяет сервер по уровню
 * Академии — здесь мы только показываем замок и не даём нажать.
 */

const CATEGORIES = [
  { id: 'combat', icon: 'technology-combat' },
  { id: 'economy', icon: 'technology-economy' },
  { id: 'support', icon: 'technology-support' },
  { id: 'boss', icon: 'technology-boss-siege' },
];

/** Стоимость узла с учётом уже поднятых уровней. */
function nodeCost(tech, lvl) {
  const scale = Math.pow(tech.costScale || 1.5, lvl);
  return {
    glory: Math.round((tech.baseCost || 0) * scale),
    res: Object.fromEntries(
      Object.entries(tech.resCost || {}).map(([k, v]) => [k, Math.round(v * scale)]),
    ),
  };
}

export default function AllianceTechTree({ guild, config, canManage, busy, onUpgradeTech }) {
  const { t } = useI18n();
  const { at, tab } = useStageBox();
  // null — все категории свёрнуты (владелец просил уметь закрывать).
  const [openCat, setOpenCat] = useState('combat');
  const [pickedId, setPickedId] = useState(null);

  const techTree = config?.techTree || [];
  const academyLvl = guild.buildings?.academy || 0;
  const learned = CATEGORIES.reduce((sum, c) => sum + techTree
    .filter((x) => (x.category || 'combat') === c.id)
    .reduce((s, x) => s + (guild.tech?.[x.id] || 0), 0), 0);

  const byCat = (id) => techTree.filter((x) => (x.category || 'combat') === id);
  const openNodes = openCat ? byCat(openCat) : [];
  const closed = CATEGORIES.filter((c) => c.id !== openCat);

  // Выбранный узел: по умолчанию первый доступный, иначе первый в цепочке.
  const picked = openNodes.find((x) => x.id === pickedId)
    || openNodes.find((x) => (x.requiresAcademy || 0) <= academyLvl && (guild.tech?.[x.id] || 0) < x.maxLevel)
    || openNodes[0];
  const pickedLvl = picked ? (guild.tech?.[picked.id] || 0) : 0;
  const pickedMaxed = picked ? pickedLvl >= picked.maxLevel : false;
  const pickedLocked = picked ? (picked.requiresAcademy || 0) > academyLvl : true;
  const cost = picked && !pickedMaxed ? nodeCost(picked, pickedLvl) : null;

  return (
    <>
      {/* Панель очков: уровень Академии и сколько узлов уже поднято. */}
      <div className="al-stage__box al-tech__points" data-edit-key={`${tab}.techPoints`} style={at('techPoints', L.points)}>
        <span className="al-tech__points-body">
          <b data-edit-key={`${tab}.techPointsTitle`} data-edit-text="" style={at('techPointsTitle', undefined)}>{t('alliance.dev.techLearned', { n: learned })}</b>
          <em data-edit-key={`${tab}.techPointsHint`} data-edit-text="" style={at('techPointsHint', undefined)}>{t('alliance.hq.techRequiresAcademy', { n: Math.min(5, academyLvl + 1) })}</em>
        </span>
      </div>
      <div className="al-stage__box al-tech__points-icon" data-edit-key={`${tab}.techPointsIcon`} style={at('techPointsIcon', L.pointsIcon)}>
        {/* В пакете v4 нет отдельной иконки «активность» — берём свиток
            заданий: панель показывает, сколько узлов уже изучено. */}
        <NavIcon src={allianceIcon('alliance-tasks')} alt="" />
      </div>

      {/* Раскрытая категория. */}
      <div className="al-stage__box al-tech__open-icon" data-edit-key={`${tab}.techOpenIcon`} style={at('techOpenIcon', L.openIcon)}>
        <NavIcon src={allianceIcon(CATEGORIES.find((c) => c.id === openCat).icon)} alt="" />
      </div>
      {/* Заголовок раскрытой категории — кнопка: по нажатию она сворачивается,
          и на экране остаются все четыре строки (замечание владельца: «не
          получается закрыть»). */}
      <button
        type="button"
        className="al-stage__box al-stage__hit al-tech__open-title"
        data-edit-key={`${tab}.techOpenTitle`}
        data-edit-text=""
        style={at('techOpenTitle', L.openTitle)}
        onClick={() => { setOpenCat(null); setPickedId(null); }}
      >
        {t(`alliance.dev.tech_${openCat}`)}
        <span className="al-tech__close" aria-hidden>✕</span>
      </button>

      {openNodes.slice(0, 3).map((tech, i) => {
        const lvl = guild.tech?.[tech.id] || 0;
        const locked = (tech.requiresAcademy || 0) > academyLvl;
        const maxed = lvl >= tech.maxLevel;
        return (
          <React.Fragment key={tech.id}>
            <button
              type="button"
              className={`al-stage__box al-stage__hit al-tech__node${picked?.id === tech.id ? ' is-picked' : ''}${locked ? ' is-locked' : ''}${maxed ? ' is-maxed' : ''}`}
              style={at(`techNode${i}`, L.nodes[i])}
              onClick={() => setPickedId(tech.id)}
            >
              <NavIcon src={allianceIcon(CATEGORIES.find((c) => c.id === openCat).icon)} alt="" className="al-tech__node-art" />
              <b>{lvl} / {tech.maxLevel}</b>
              {locked && <span className="al-tech__node-lock" aria-hidden>🔒</span>}
            </button>
            <span className="al-stage__box al-tech__node-label" data-edit-key={`${tab}.techLabel${i}`} data-edit-text="" style={at(`techLabel${i}`, L.nodeLabels[i])}>
              {tech.nameKey ? t(tech.nameKey) : tech.name}
            </span>
          </React.Fragment>
        );
      })}

      {/* Стоимость выбранного узла — существующими ресурсами игры. */}
      <div className="al-stage__box al-tech__cost" data-edit-key={`${tab}.techCost`} style={at('techCost', L.cost)}>
        {picked && !pickedMaxed && cost ? (
          <>
            {['gold', 'wood', 'stone', 'iron', 'crystals'].filter((k) => cost.res[k] > 0).map((k) => (
              <span key={k} className={`al-tech__cost-cell${k === 'crystals' ? ' al-tech__cost-cell--premium' : ''}`}>
                <ResourceIcon type={k} size="xs" />{fmt(cost.res[k])}
              </span>
            ))}
          </>
        ) : (
          <span className="al-tech__cost-empty">{pickedMaxed ? t('alliance.dev.techMaxed') : t('alliance.dev.techPick')}</span>
        )}
      </div>

      <button
        type="button"
        className="al-stage__box al-stage__hit al-stage__cta al-tech__cta"
        data-edit-key={`${tab}.techCta`}
        style={at('techCta', L.cta)}
        disabled={!picked || pickedMaxed || pickedLocked || !canManage || busy}
        onClick={() => picked && onUpgradeTech(picked.id)}
      >
        {pickedLocked && picked
          ? t('alliance.hq.techRequiresAcademy', { n: picked.requiresAcademy })
          : t('alliance.dev.research')}
      </button>

      {/* Свёрнутые категории — три оставшиеся строки. */}
      {closed.map((cat, i) => {
        const nodes = byCat(cat.id);
        const total = nodes.reduce((s, x) => s + (guild.tech?.[x.id] || 0), 0);
        const max = nodes.reduce((s, x) => s + x.maxLevel, 0);
        return (
          <button
            key={cat.id}
            type="button"
            className="al-stage__box al-stage__hit al-tech__row"
            data-edit-key={`${tab}.techRow${i}`}
            style={at(`techRow${i}`, openCat ? L.rows[i] : (L.rowsAll?.[i] || L.rows[i]))}
            onClick={() => { setOpenCat(cat.id); setPickedId(null); }}
          >
            <NavIcon src={allianceIcon(cat.icon)} alt="" className="al-tech__row-icon" data-edit-key={`${tab}.techRowIcon`} data-edit-inline="" style={at('techRowIcon', undefined)} />
            <b data-edit-key={`${tab}.techRowName`} data-edit-text="" style={at('techRowName', undefined)}>{t(`alliance.dev.tech_${cat.id}`)}</b>
            <em data-edit-key={`${tab}.techRowCount`} data-edit-text="" style={at('techRowCount', undefined)}>{total} / {max}</em>
          </button>
        );
      })}
    </>
  );
}
