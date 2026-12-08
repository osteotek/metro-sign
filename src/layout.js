// How big the sign is drawn. Pure arithmetic, so it can be tested without a browser.

/** The housing in LED pitches; keep in step with styles.css. */
export const HOUSING = { width: 284, height: 134 };

/**
 * Whole device pixels per LED such that the housing fits a width × height (CSS px) area.
 * rotated: the sign is turned a quarter turn, so its long side runs down the screen.
 * A whole number of device pixels keeps every LED the same size and crisp.
 */
export function ledPitch(width, height, dpr = 1, rotated = false) {
  const phone = Math.min(width, height) < 500; // little room to spare: keep only a thin margin
  const across = width * (phone ? 0.98 : 0.94);
  const down = height * (phone ? 0.96 : 0.9);
  const fit = rotated
    ? Math.min(across / HOUSING.height, down / HOUSING.width)
    : Math.min(across / HOUSING.width, down / HOUSING.height);
  return Math.max(1, Math.floor(fit * dpr));
}

/**
 * Whether to draw wider gaps between LED dots: only on touch screens whose LEDs come out smaller
 * than 4 CSS pixels, which in practice means phones. Laptops with dense displays keep the
 * normal gaps; widening them there only made the text dimmer.
 */
export function wideGaps(pitch, dpr, touch) {
  return touch && pitch / dpr < 4;
}
