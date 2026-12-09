// The line badge on its own, as cells: for the page's tab icon and the app icons.

import { Framebuffer } from '../../core/framebuffer.js';
import { BADGE_SIZE, COLOR, drawBadge } from './screens.js';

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
