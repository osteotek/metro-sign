// How big the sign is drawn. Pure arithmetic, so it can be tested without a browser.

/**
 * Whole device pixels per LED such that a housing ({ width, height } in LED pitches) fits a
 * width × height (CSS px) area.
 * rotated: the sign is turned a quarter turn, so its long side runs down the screen.
 * A whole number of device pixels keeps every LED the same size and crisp.
 */
export function ledPitch(width, height, dpr, rotated, housing) {
  const phone = Math.min(width, height) < 500; // little room to spare: keep only a thin margin
  const across = width * (phone ? 0.98 : 0.94);
  const down = height * (phone ? 0.96 : 0.9);
  const fit = rotated
    ? Math.min(across / housing.height, down / housing.width)
    : Math.min(across / housing.width, down / housing.height);
  return Math.max(1, Math.floor(fit * dpr));
}
