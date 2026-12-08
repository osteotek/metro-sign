// The page's icon: the line badge exactly as the sign draws it, in the chosen line's colour.

import { Framebuffer } from './framebuffer.js';
import { BADGE_SIZE, COLOR, drawBadge } from './screens.js';

export const BADGE_DARK = '#0B0C0E'; // the unlit LEDs that spell the number

/**
 * The badge as BADGE_SIZE rows of BADGE_SIZE cells: 0 outside the disc, 1 the disc,
 * 2 the line number cut out of it.
 */
export function badgeCells(line) {
  const disc = new Framebuffer(BADGE_SIZE, BADGE_SIZE);
  disc.fillDisc(0, 0, BADGE_SIZE, COLOR.line);
  const badge = new Framebuffer(BADGE_SIZE, BADGE_SIZE);
  drawBadge(badge, 0, 0, line);
  const rows = [];
  for (let y = 0; y < BADGE_SIZE; y++) {
    const row = [];
    for (let x = 0; x < BADGE_SIZE; x++) row.push(disc.get(x, y) ? (badge.get(x, y) ? 1 : 2) : 0);
    rows.push(row);
  }
  return rows;
}

/** A PNG data URL of the badge, `scale` pixels per LED, transparent outside the disc. */
export function badgeIconURL(line, color, scale = 3) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = BADGE_SIZE * scale;
  const g = canvas.getContext('2d');
  badgeCells(line).forEach((row, y) =>
    row.forEach((cell, x) => {
      if (!cell) return;
      g.fillStyle = cell === 1 ? color : BADGE_DARK;
      g.fillRect(x * scale, y * scale, scale, scale);
    }),
  );
  return canvas.toDataURL('image/png');
}
