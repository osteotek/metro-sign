// The page's tab icon: the sign's own badge, drawn LED by LED.

export const BADGE_DARK = '#0B0C0E'; // the unlit LEDs that spell the number

/**
 * A PNG data URL of a badge given as rows of cells (0 outside it, 1 lit, 2 the dark figure cut
 * out of it), `scale` pixels per LED, transparent outside.
 */
export function badgeIconURL(cells, color, scale = 3) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = cells.length * scale;
  const g = canvas.getContext('2d');
  cells.forEach((row, y) =>
    row.forEach((cell, x) => {
      if (!cell) return;
      g.fillStyle = cell === 1 ? color : BADGE_DARK;
      g.fillRect(x * scale, y * scale, scale, scale);
    }),
  );
  return canvas.toDataURL('image/png');
}
