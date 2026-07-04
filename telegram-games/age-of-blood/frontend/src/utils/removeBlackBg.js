/** Кэш прозрачных спрайтов — чёрный фон вырезается через canvas */
const cache = new Map();

/**
 * Делает пиксели близкие к чёрному прозрачными. Возвращает dataURL PNG.
 */
export function processSpriteRemoveBlack(src, threshold = 62) {
  if (!src) return Promise.resolve(src);
  if (cache.has(src)) return Promise.resolve(cache.get(src));

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const px = imageData.data;
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i];
          const g = px[i + 1];
          const b = px[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          let bg = 0;
          if (max <= threshold) {
            bg = 1;
          } else if (max <= threshold + 90 && sat < 0.14) {
            bg = 1 - (max - threshold) / 90;
          } else if (max <= threshold + 45) {
            bg = 1 - (max - threshold) / 45;
          }
          if (bg >= 1) {
            px[i + 3] = 0;
          } else if (bg > 0) {
            px[i + 3] = Math.round(px[i + 3] * (1 - bg));
          }
        }
        ctx.putImageData(imageData, 0, 0);
        const url = canvas.toDataURL('image/png');
        cache.set(src, url);
        resolve(url);
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}
