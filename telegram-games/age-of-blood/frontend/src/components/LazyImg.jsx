import React, { useEffect, useRef, useState } from 'react';

/**
 * Lazy image with viewport observer + skeleton placeholder.
 * Keeps network quiet for offscreen cards on mobile / Telegram WebView.
 */
export default function LazyImg({
  className,
  wrapperClassName = '',
  alt = '',
  src,
  onError,
  rootMargin = '240px',
  skeletonClassName = '',
  showSkeleton = true,
  ...rest
}) {
  const boxRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const node = boxRef.current;
    if (!node) return undefined;
    if (!('IntersectionObserver' in window)) {
      setVisible(true);
      return undefined;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        io.disconnect();
      }
    }, { rootMargin });
    io.observe(node);
    return () => io.disconnect();
  }, [rootMargin, src]);

  useEffect(() => {
    setLoaded(false);
  }, [src]);

  return (
    <span
      ref={boxRef}
      className={`lazy-img ${loaded ? 'lazy-img--loaded' : ''}${wrapperClassName ? ` ${wrapperClassName}` : ''}`}
    >
      {showSkeleton && !loaded && (
        <span className={`lazy-img__skeleton${skeletonClassName ? ` ${skeletonClassName}` : ''}`} aria-hidden />
      )}
      {visible && (
        <img
          className={`lazy-img__img${className ? ` ${className}` : ''}`}
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={onError}
          {...rest}
        />
      )}
    </span>
  );
}
