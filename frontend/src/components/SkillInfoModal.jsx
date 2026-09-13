import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import SkillIcon from './SkillIcon';
import { heroSkillText } from '../utils/heroSkillText';
import { skillTaxonomy, SKILL_MAX_LEVEL, inferSkillBehavior, skillCcChips, skillBuffChips } from '../utils/skillStats';
import { describeSkill, describeCooldown, describeNextPerk } from '../utils/skillDescribe';
import './SkillInfoModal.css';

const SCHOOL_ICON = { attack: '⚔', magic: '✦', heal: '✚', support: '⛨', control: '⛓', passive: '♾' };
const TARGET_ICON = {
  enemyOne: '◎', enemyGroup: '◉', enemyTwo: '⚔', enemyWeakest: '☠', enemyStrongest: '♛',
  allySquad: '⚑', allyGroup: '⚑', allyTwo: '⚑', selfCommander: '☗', selfOrTeam: '☗', self: '☗',
};

// Глоссарий эффектов (2026-09-13, аудит: «одно значение на эффект + глоссарий»):
// под текстом навыка — что делает каждый статус, который он накладывает.
// Правила берутся из тех же подсказок, что и бейджи статусов в бою
// (battleScene.statusTip) — без своих чисел: числа уже в тексте навыка.
const CHIP_TO_STATUS = {
  stun: 'stun', freeze: 'frozen', sleep: 'sleep', silence: 'silence', blind: 'blind',
  bleed: 'bleed', burn: 'burn', poison: 'poison', wither: 'wither', antiHeal: 'wither',
  expose: 'expose', curse: 'curse', mark: 'mark',
  shield: 'shield', buffAtk: 'buff', buffEvasion: 'evasion', regen: 'regen', haste: 'haste',
};
function glossaryKeys(skill) {
  const keys = [...skillCcChips(skill), ...skillBuffChips(skill)]
    .map((c) => CHIP_TO_STATUS[c.key]).filter(Boolean);
  const b = inferSkillBehavior(skill);
  if (b.taunt) keys.push('taunt');
  if (b.immune) keys.push('immune');
  if (b.lifesteal) keys.push('vamp');
  if (b.reflect) keys.push('thorns');
  return [...new Set(keys)];
}

/**
 * Окно навыка (2026-09-12, по референсу владельца «Повышение навыков»):
 * иконка, имя, «Ур. 1 ››› 2 · МАКС», КД, три бирки и ОДИН понятный текст с
 * числами «сейчас → после улучшения». Вместо россыпи чипов и таблицы уровней,
 * на которые игроки жаловались «слишком много написано и непонятно».
 *
 * Портал в body: position:fixed внутри вкладки уезжает за экран (backdrop-filter
 * у .tab-content и transform у body).
 */
export default function SkillInfoModal({
  skill, role, heroLevel, cost, costIcon, canAfford, maxed, busy, onUpgrade, onClose,
}) {
  const { t, locale } = useI18n();
  useEffect(() => {
    if (!skill) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [skill, onClose]);
  if (!skill) return null;

  const level = Math.max(0, Number(skill.level) || 0);
  const locked = Number(heroLevel) < Number(skill.unlockLevel || 1);
  // Закрытый навык показываем на первом уровне: игрок видит, что получит.
  const shown = locked && level < 1 ? { ...skill, level: 1 } : skill;
  const lines = describeSkill(shown, { t, locale, role });
  const cd = describeCooldown(shown, { t, locale });
  const perk = !locked && !maxed ? describeNextPerk(shown, { t }) : null;
  const tax = skillTaxonomy(shown, { role });
  const gloss = skill.passive ? [] : glossaryKeys(shown);
  const isMax = maxed || level >= SKILL_MAX_LEVEL;

  return createPortal(
    <div className="skill-modal-overlay" onClick={onClose} role="presentation">
      <div
        className="skill-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="skill-modal-name"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="skill-modal__head">
          <h3 className="skill-modal__title">{t('skillModal.title')}</h3>
          <button type="button" className="skill-modal__close" onClick={onClose} aria-label={t('skillModal.close')}>✕</button>
        </div>

        <div className="skill-modal__top">
          <div className="skill-modal__frame">
            <SkillIcon skill={skill} locked={locked} size="lg" />
          </div>
          <div className="skill-modal__meta">
            <p className="skill-modal__name" id="skill-modal-name">{heroSkillText(skill, 'name', t)}</p>
            <p className="skill-modal__lvl">
              <span>{t('skillModal.level', { n: level })}</span>
              {!isMax && (
                <>
                  <span className="skill-modal__arrows" aria-hidden>›››</span>
                  <span className="skill-modal__next">{level + 1}</span>
                </>
              )}
              <span className="skill-modal__max">{isMax ? t('skillModal.max') : `${t('skillModal.max')} ${SKILL_MAX_LEVEL}`}</span>
            </p>
            {cd && <p className="skill-modal__cd">{cd}</p>}
            <ul className="skill-modal__tags">
              <li className={`skill-modal__tag skill-modal__tag--${tax.type}`}>
                <span aria-hidden>{tax.type === 'passive' ? '♾' : '⚡'}</span>{t(`skillSlot.${skill.passive ? 4 : skill.slot}`)}
              </li>
              <li className={`skill-modal__tag skill-modal__tag--${tax.school}`}>
                <span aria-hidden>{SCHOOL_ICON[tax.school] || '•'}</span>{t(`skillTax.school.${tax.school}`)}
              </li>
              <li className="skill-modal__tag">
                <span aria-hidden>{TARGET_ICON[tax.target] || '•'}</span>{t(`skillTax.target.${tax.target}`)}
              </li>
            </ul>
          </div>
        </div>

        <div className="skill-modal__desc">
          {lines.map((line, i) => <p key={i}>{line}</p>)}
          {perk && <p className="skill-modal__perk">{t('skillModal.nextPerk', { perk })}</p>}
        </div>

        {gloss.length > 0 && (
          <div className="skill-modal__gloss">
            <p className="skill-modal__gloss-title">{t('skillModal.effects')}</p>
            <dl>
              {gloss.map((k) => (
                <div key={k} className="skill-modal__gloss-row">
                  <dt>{t(`battleScene.statusTip.${k}.name`)}</dt>
                  <dd>{t(`battleScene.statusTip.${k}.desc`)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        <div className="skill-modal__foot">
          {locked && <p className="skill-modal__note">{t('skillModal.locked', { n: skill.unlockLevel })}</p>}
          {!locked && isMax && <p className="skill-modal__note">{t('skillModal.maxed')}</p>}
          {!locked && !isMax && (
            <>
              {cost != null && (
                <span className={`skill-modal__cost${canAfford ? '' : ' skill-modal__cost--poor'}`}>
                  {costIcon && <img src={costIcon} alt="" />} {cost}
                </span>
              )}
              <button
                type="button"
                className="btn skill-modal__upgrade"
                disabled={!canAfford || busy}
                onClick={onUpgrade}
              >
                {t('skillModal.upgrade')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
