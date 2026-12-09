// Colours of the lit LEDs, and how the brightness setting dims them.

/** A '#RRGGBB' colour at a fraction of its brightness. */
export function dim(color, brightness) {
  if (brightness >= 1) return color;
  const channel = (i) => Math.round(parseInt(color.slice(i, i + 2), 16) * brightness).toString(16).padStart(2, '0');
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** The signs' brightness settings, in percent, and the fraction for whatever was asked for. */
export const BRIGHTNESS_LEVELS = [100, 75, 50, 30];
export function brightnessFrom(percent) {
  const value = Number(percent);
  return Number.isFinite(value) && value > 0 ? Math.min(100, Math.max(10, value)) / 100 : 1;
}

/** The brightness setting as every sign offers it. */
export const BRIGHTNESS_OPTION = {
  key: 'brightness',
  kind: 'choice',
  label: 'Brightness',
  labelRu: 'Яркость',
  default: '100',
  choices: BRIGHTNESS_LEVELS.map((percent) => [String(percent), `${percent}%`]),
};
