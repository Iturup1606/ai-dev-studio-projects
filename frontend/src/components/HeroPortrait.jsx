import { useI18n } from '../i18n';
import './HeroPortrait.css';

const PLACEHOLDER = '/images/heroes/placeholder.png';

export default function HeroPortrait({
  src,
  frame = 'common',
  size = 'md',
  alt = '',
  element,
  level,
  className = '',
  emptyGlyph = '⚔️',
}) {
  const { t } = useI18n();
  return (
    <div
      className={[
        'hero-portrait',
        `hero-portrait--${frame}`,
        `hero-portrait--${size}`,
        className,
      ].filter(Boolean).join(' ')}
      aria-hidden={!alt}
    >
      {element && <span className="hero-portrait__element">{element}</span>}
      {src ? (
        <img
          src={src}
          alt={alt}
          onError={(e) => { e.target.src = PLACEHOLDER; }}
        />
      ) : (
        <span className="hero-portrait__ph">{emptyGlyph}</span>
      )}
      {level != null && <span className="hero-portrait__lvl">{t('common.lvlShort', { n: level })}</span>}
    </div>
  );
}
