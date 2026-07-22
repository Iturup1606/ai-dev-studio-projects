export function preloadImage(src) {
  if (!src || typeof src !== 'string') return;
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
}

export function extractBackgroundUrls(style) {
  const raw = style?.backgroundImage || '';
  if (!raw || typeof raw !== 'string') return [];
  const matches = raw.match(/url\(['"]?([^'")]+)['"]?\)/g) || [];
  return matches
    .map((m) => m.replace(/^url\(['"]?/, '').replace(/['"]?\)$/, ''))
    .filter(Boolean);
}
