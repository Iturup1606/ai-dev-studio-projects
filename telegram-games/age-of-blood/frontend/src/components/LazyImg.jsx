import React from 'react';

/** Lazy-loaded img with native loading="lazy" and async decode. */
export default function LazyImg({ className, alt = '', src, onError, ...rest }) {
  return (
    <img
      className={className}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={onError}
      {...rest}
    />
  );
}
