import './HeroPortrait.css';

const PLACEHOLDER = '/images/heroes/placeholder.png';

export default function HeroPortrait({
  src,
  frame = 'bronze',
  size = 'md',
  alt = '',
  element,
  level,
  className = '',
  emptyGlyph = '⚔️',
}) {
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
      {level != null && <span className="hero-portrait__lvl">Ур.{level}</span>}
    </div>
  );
}
